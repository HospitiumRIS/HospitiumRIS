import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  diffProposalSnapshots,
  displayValue,
  missingResponses,
  pairResponses,
  pendingRevision,
  proposalSnapshot,
  splitRequirements,
  versionStatusForDecision,
} from '../src/lib/proposal-versions.js';
import {
  checkResubmission,
  closeVersionWithDecision,
  currentVersionNumber,
  recordSubmittedVersion,
} from '../src/lib/proposal-versions-server.js';
import { ensureProposalInReviewPipeline } from '../src/lib/proposal-review-pipeline.js';

/** In-memory client: one proposal, its versions, tracking and a deferred stage. */
function fakeClient(proposal, { versions = [], tracking = true } = {}) {
  const db = {
    proposal: { id: 'p1', institutionId: 'i1', ...proposal },
    versions: versions.map((v, i) => ({ id: `v${i + 1}`, ...v })),
    tracking: tracking ? { id: 't1', proposalId: 'p1', overallStatus: 'IN_PROGRESS' } : null,
    progress: tracking ? [{ id: 'g1', trackingId: 't1', stageId: 's1', status: 'DEFERRED' }] : [],
  };
  const byNumber = (dir) => [...db.versions].sort((a, b) => dir * (a.versionNumber - b.versionNumber));
  const client = {
    proposal: {
      findUnique: async () => ({ ...db.proposal }),
      update: async ({ data }) => Object.assign(db.proposal, data),
    },
    proposalVersion: {
      findMany: async () => byNumber(1),
      findFirst: async () => byNumber(-1)[0] || null,
      create: async ({ data }) => { const v = { id: `v${db.versions.length + 1}`, ...data }; db.versions.push(v); return v; },
      update: async ({ where, data }) => Object.assign(db.versions.find((v) => v.id === where.id), data),
    },
    proposalReviewTracking: {
      findUnique: async () => (db.tracking ? { ...db.tracking } : null),
      update: async ({ data }) => Object.assign(db.tracking, data),
      create: async () => { db.tracking = { id: 't2' }; return db.tracking; },
    },
    proposalStageProgress: {
      updateMany: async ({ where, data }) => { db.progress.filter((p) => p.status === where.status).forEach((p) => Object.assign(p, data)); },
      create: async () => ({}),
    },
    proposalReviewPipeline: { findFirst: async () => null, findUnique: async () => null, create: async () => ({ id: 'pl', stages: [] }) },
    proposalReviewStage: { createMany: async () => ({}) },
    user: { findFirst: async () => null },
  };
  return { client, db };
}

const BASE = {
  title: 'TOTO-CARE',
  principalInvestigator: 'Justinah Kavata',
  startDate: new Date('2027-01-01T00:00:00Z'),
  totalBudgetAmount: { toFixed: () => '', toString: () => '1500000' }, // Prisma Decimal-like
  researchObjectives: '',
  methodology: '',
  coInvestigators: [{ name: 'Y', role: 'Co' }],
  customAnswers: { q1: 'yes' },
};

describe('proposal versions: pure helpers', () => {
  it('snapshots plain JSON (dates as ISO, decimals as numbers)', () => {
    const s = proposalSnapshot(BASE);
    assert.equal(s.startDate, '2027-01-01T00:00:00.000Z');
    assert.equal(s.totalBudgetAmount, 1500000);
    assert.equal(s.submissionRoute, 'FORM');
  });

  it('ignores formatting-only differences (backfilled SQL values vs app values)', () => {
    const fromSql = { ...proposalSnapshot(BASE), startDate: '2027-01-01T00:00:00', totalBudgetAmount: '1500000.00', customAnswers: { q1: 'yes' } };
    assert.deepEqual(diffProposalSnapshots(fromSql, proposalSnapshot(BASE)), []);
    assert.deepEqual(diffProposalSnapshots({ abstract: '<p>Hi</p>' }, { abstract: 'Hi' }), []);
  });

  it('lists the fields that changed, readable', () => {
    const before = proposalSnapshot(BASE);
    const after = proposalSnapshot({ ...BASE, methodology: '<p>Stepped-wedge trial</p>', coInvestigators: [{ name: 'Y', role: 'Co' }, { name: 'Z' }] });
    const changes = diffProposalSnapshots(before, after);
    assert.deepEqual(changes.map((c) => c.field), ['coInvestigators', 'methodology']);
    assert.equal(changes[1].from, '');
    assert.equal(changes[1].to, 'Stepped-wedge trial');
    assert.equal(changes[0].to, 'Y (Co)\nZ');
  });

  it('splits requirements by line, stripping bullets and numbering', () => {
    assert.deepEqual(splitRequirements('1. Add objectives\n2) Add methods\n- Fill the abstract\n\n'), ['Add objectives', 'Add methods', 'Fill the abstract']);
    assert.deepEqual(splitRequirements('Please complete the empty sections.'), ['Please complete the empty sections.']);
    assert.deepEqual(splitRequirements('<p>One</p><p>Two</p>'), ['One', 'Two']);
    assert.deepEqual(splitRequirements(''), []);
  });

  it('finds requirements without a response and pairs the rest', () => {
    const reqs = ['A', 'B'];
    assert.deepEqual(missingResponses(reqs, { 0: 'done', 1: '  ' }), [1]);
    assert.deepEqual(missingResponses(reqs, ['done', 'also']), []);
    assert.deepEqual(pairResponses(reqs, { 0: 'done', 1: 'also' }), [{ requirement: 'A', response: 'done' }, { requirement: 'B', response: 'also' }]);
  });

  it('maps decisions to version statuses', () => {
    assert.equal(versionStatusForDecision('requires_revision'), 'REVISION_REQUESTED');
    assert.equal(versionStatusForDecision('APPROVED'), 'APPROVED');
    assert.equal(versionStatusForDecision('rejected'), 'REJECTED');
  });

  it('shows the pending revision only when the latest version asked for one', () => {
    assert.equal(pendingRevision([{ versionNumber: 1, status: 'IN_REVIEW' }]), null);
    const p = pendingRevision([{ versionNumber: 1, status: 'REVISION_REQUESTED', decision: { requirements: 'A\nB' } }]);
    assert.deepEqual(p.requirements, ['A', 'B']);
  });

  it('displays answers and files by name', () => {
    assert.equal(displayValue('budgetDocuments', [{ originalName: 'budget.xlsx' }]), 'budget.xlsx');
    assert.equal(displayValue('customAnswers', { q1: 'yes' }), 'q1: yes');
  });
});

describe('proposal versions: submission, decision, resubmission', () => {
  it('first submission creates v1; a second call while in review creates nothing', async () => {
    const { client, db } = fakeClient({ ...BASE, status: 'DRAFT' }, { tracking: false });
    await recordSubmittedVersion(client, 'p1', { userId: 'u1' });
    await recordSubmittedVersion(client, 'p1', { userId: 'u1' });
    assert.equal(db.versions.length, 1);
    assert.equal(db.versions[0].versionNumber, 1);
    assert.equal(db.versions[0].changes, null);
    assert.equal(db.versions[0].submittedById, 'u1');
  });

  it('a revision decision closes v1 with its requirements', async () => {
    const { client, db } = fakeClient({ ...BASE, status: 'UNDER_REVIEW' }, { versions: [{ versionNumber: 1, status: 'IN_REVIEW', snapshot: proposalSnapshot(BASE) }] });
    const n = await closeVersionWithDecision(client, 'p1', { decision: 'requires_revision', requirements: 'Add objectives\nAdd methods', byName: 'Director' });
    assert.equal(n, 1);
    assert.equal(db.versions[0].status, 'REVISION_REQUESTED');
    assert.equal(db.versions[0].decision.requirements, 'Add objectives\nAdd methods');
    assert.equal(await currentVersionNumber(client, 'p1'), 1);
  });

  it('resubmitting no longer needs written responses (#264)', async () => {
    const versions = [{ versionNumber: 1, status: 'REVISION_REQUESTED', snapshot: proposalSnapshot(BASE), decision: { requirements: 'Add objectives\nAdd methods' } }];
    const { client } = fakeClient({ ...BASE, status: 'REVISION_REQUESTED' }, { versions });
    assert.equal(await checkResubmission(client, 'p1', {}), null);
  });

  it('the PUT resubmission (status already saved) becomes v2 with changes and responses, and reopens the stage', async () => {
    const versions = [{ versionNumber: 1, status: 'REVISION_REQUESTED', snapshot: proposalSnapshot(BASE), decision: { requirements: 'Add objectives\nAdd methods' } }];
    // The PUT route writes the new status and content first, then calls the pipeline.
    const { client, db } = fakeClient({
      ...BASE,
      status: 'UNDER_REVIEW',
      researchObjectives: 'Reduce newborn deaths',
      methodology: 'Stepped-wedge trial',
      revisionResponses: { 0: 'Objectives added', 1: 'Methods added' },
    }, { versions });
    await ensureProposalInReviewPipeline(client, 'p1', { status: 'UNDER_REVIEW', previousStatus: 'REVISION_REQUESTED', userId: 'u1' });

    assert.equal(db.versions.length, 2);
    const v2 = db.versions[1];
    assert.equal(v2.versionNumber, 2);
    assert.equal(v2.status, 'IN_REVIEW');
    assert.deepEqual(v2.changes.map((c) => c.field), ['researchObjectives', 'methodology']);
    // Each requested change with its status from the edits, plus the optional note (#264).
    assert.deepEqual(v2.responses.map((r) => [r.requirement, r.status, r.changedFields, r.response]), [
      ['Add objectives', 'changed', ['Research objectives'], 'Objectives added'],
      ['Add methods', 'changed', ['Methodology'], 'Methods added'],
    ]);
    assert.equal(db.proposal.revisionResponses, null, 'draft responses move onto the version');
    assert.equal(db.progress[0].status, 'IN_PROGRESS', 'the stage that asked for revisions resumes');
    assert.equal(db.versions[0].status, 'REVISION_REQUESTED', 'v1 keeps its own outcome');

    // The submit call that follows the save makes no extra version.
    await ensureProposalInReviewPipeline(client, 'p1', { status: 'UNDER_REVIEW', userId: 'u1' });
    assert.equal(db.versions.length, 2);
  });

  it('reading the pipeline never creates a version', async () => {
    const versions = [{ versionNumber: 1, status: 'REVISION_REQUESTED', snapshot: proposalSnapshot(BASE), decision: { requirements: 'A' } }];
    const { client, db } = fakeClient({ ...BASE, status: 'REVISION_REQUESTED' }, { versions });
    await ensureProposalInReviewPipeline(client, 'p1', { status: 'REVISION_REQUESTED' });
    assert.equal(db.versions.length, 1);
    assert.equal(db.proposal.status, 'REVISION_REQUESTED');
  });

  it('decisions, stage reviews and saves are wired to versions', () => {
    const review = readFileSync('src/app/api/proposals/[id]/review/route.js', 'utf8');
    assert.match(review, /closeVersionWithDecision\(prisma, id/);
    assert.match(review, /proposalVersion,/);
    const stage = readFileSync('src/app/api/proposals/[id]/review-stage/route.js', 'utf8');
    assert.match(stage, /reviewerId: identity\.reviewerId, proposalVersion \}/);
    const put = readFileSync('src/app/api/proposals/[id]/route.js', 'utf8');
    assert.match(put, /previousStatus: existingProposal\.status/);
    assert.doesNotMatch(put, /checkResubmission\(prisma, id/, 'written responses are optional now (#264)');
  });
});
