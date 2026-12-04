import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ROUTES, buildStages, normalizeWorkflow, stageType,
} from '../src/lib/ethics-versions.js';
import {
  REVIEW_SECTIONS,
  applicantReviewView,
  assignableReviewer,
  boardStageAhead,
  canManageEthicsReviewers,
  canRecordBoardVerdict,
  cleanReviewInput,
  currentStage,
  parseDueDate,
  reviewProgress,
  reviewStageComplete,
  reviewerAssignmentView,
  routeHasPendingReview,
  stageDecisionCheck,
  staffAssignmentView,
  transitionCheck,
  validateBoardVerdict,
  validateReviewSubmission,
} from '../src/lib/ethics-review.js';
import { canAccessEthicsApplication, isAssignedEthicsReviewer } from '../src/lib/ethics-access.js';
import { advanceReviewStageIfComplete } from '../src/lib/ethics-review-server.js';

const types = (route) => route.map((s) => s.type);
const user = (accountType, extra = {}) => ({ id: `u-${accountType}`, accountType, secondaryInstitutionId: 'inst-A', ...extra });
const office = user('RESEARCH_ADMIN');
const chair = user('ETHICS_CHAIR');
const reviewer = user('ETHICS_REVIEWER');
const researcher = user('RESEARCHER');
const same = { sharesTenant: true, isApplicant: false };

const allRated = Object.fromEntries(REVIEW_SECTIONS.map((s) => [s.key, 'SATISFACTORY']));

describe('stage types', () => {
  it('default routes follow the committee: screening, reviewers, board', () => {
    for (const k of ['INITIAL', 'REVISION', 'AMENDMENT_MAJOR']) assert.deepEqual(types(DEFAULT_ROUTES[k]), ['SCREENING', 'REVIEW', 'BOARD'], k);
    for (const k of ['AMENDMENT_MINOR', 'RENEWAL']) assert.deepEqual(types(DEFAULT_ROUTES[k]), ['SCREENING', 'BOARD'], k);
    assert.deepEqual(types(DEFAULT_ROUTES.EXTERNAL), ['VERIFICATION']);
  });

  it('stages saved before types existed get one from their role label', () => {
    assert.equal(stageType({ role: 'Assigned reviewers' }), 'REVIEW');
    assert.equal(stageType({ role: 'ERC Chair' }), 'BOARD');
    assert.equal(stageType({ role: 'Full committee' }), 'BOARD');
    assert.equal(stageType({ role: 'ERC Secretariat' }), 'SCREENING');
    assert.equal(stageType({ role: 'Head of department' }), 'SCREENING');
    assert.equal(stageType({ role: 'Research office' }, 'EXTERNAL'), 'VERIFICATION');
    assert.equal(stageType({ role: 'Assigned reviewers', type: 'BOARD' }), 'BOARD', 'an explicit type wins');
  });

  it('a saved workflow keeps its types, and gains them when it had none', () => {
    const wf = normalizeWorkflow({ routes: { INITIAL: [{ name: 'Check', role: 'ERC Secretariat' }, { name: 'Panel', role: 'Assigned reviewers' }, { name: 'Decide', role: 'Anything', type: 'BOARD' }] } });
    assert.deepEqual(types(wf.routes.INITIAL), ['SCREENING', 'REVIEW', 'BOARD']);
    const stages = buildStages(wf.routes, 'INITIAL');
    assert.deepEqual(types(stages), ['SCREENING', 'REVIEW', 'BOARD']);
    assert.equal(stages[0].state, 'CURRENT');
  });

  it('currentStage, boardStageAhead and routeHasPendingReview read the version', () => {
    const v = { kind: 'INITIAL', stages: buildStages(DEFAULT_ROUTES, 'INITIAL') };
    assert.equal(currentStage(v).type, 'SCREENING');
    assert.equal(boardStageAhead(v), true);
    assert.equal(routeHasPendingReview(v), true);
    const minor = { kind: 'AMENDMENT_MINOR', stages: buildStages(DEFAULT_ROUTES, 'AMENDMENT_MINOR') };
    assert.equal(routeHasPendingReview(minor), false);
    const atBoard = { kind: 'INITIAL', stages: v.stages.map((s, i) => ({ ...s, state: i < 2 ? 'DONE' : 'CURRENT' })) };
    assert.equal(currentStage(atBoard).type, 'BOARD');
    assert.equal(boardStageAhead(atBoard), false);
    assert.equal(routeHasPendingReview(atBoard), false);
  });
});

describe('reviewer stage completion', () => {
  it('needs at least one assignment, and every active one submitted', () => {
    assert.equal(reviewStageComplete([]), false);
    assert.equal(reviewStageComplete([{ status: 'SUBMITTED' }, { status: 'ACCEPTED' }]), false);
    assert.equal(reviewStageComplete([{ status: 'SUBMITTED' }, { status: 'PENDING' }]), false);
    assert.equal(reviewStageComplete([{ status: 'SUBMITTED' }, { status: 'SUBMITTED' }]), true);
  });

  it('declined and withdrawn assignments do not count', () => {
    assert.equal(reviewStageComplete([{ status: 'SUBMITTED' }, { status: 'WITHDRAWN' }, { status: 'DECLINED' }]), true);
    assert.equal(reviewStageComplete([{ status: 'DECLINED' }, { status: 'WITHDRAWN' }]), false);
    const p = reviewProgress([{ status: 'SUBMITTED' }, { status: 'PENDING' }, { status: 'ACCEPTED' }, { status: 'DECLINED' }]);
    assert.deepEqual(p, { active: 3, submitted: 1, outstanding: 2, pendingResponse: 1, declined: 1, complete: false });
  });
});

describe('who decides each stage', () => {
  it('a version cannot pass the REVIEW stage until all assigned reviews are submitted', () => {
    const waiting = [{ status: 'SUBMITTED' }, { status: 'ACCEPTED' }];
    for (const who of [office, chair, user('GLOBAL_ADMIN', { secondaryInstitutionId: null })]) {
      const r = stageDecisionCheck(who, 'REVIEW', 'APPROVED', { ...same, assignments: waiting });
      assert.equal(r.ok, false, who.accountType);
      assert.equal(r.status, 409);
      assert.match(r.reason, /Waiting on 1 of 2/);
    }
    assert.equal(stageDecisionCheck(office, 'REVIEW', 'APPROVED', { ...same, assignments: [] }).ok, false);
    assert.equal(stageDecisionCheck(office, 'REVIEW', 'APPROVED', { ...same, assignments: [{ status: 'SUBMITTED' }] }).ok, true);
  });

  it('at the REVIEW stage the version can be returned, but the verdict is the board\'s', () => {
    assert.equal(stageDecisionCheck(chair, 'REVIEW', 'REVISION_REQUESTED', same).ok, true);
    assert.equal(stageDecisionCheck(office, 'REVIEW', 'REJECTED', same).ok, false);
    assert.equal(stageDecisionCheck(office, 'REVIEW', 'CONDITIONAL_APPROVAL', same).ok, false);
    assert.equal(stageDecisionCheck(reviewer, 'REVIEW', 'REVISION_REQUESTED', same).ok, false);
  });

  it('only the Head of Ethics records the board verdict when the institution has one', () => {
    const facts = { ...same, institutionHasChair: true };
    for (const d of ['APPROVED', 'CONDITIONAL_APPROVAL', 'REVISION_REQUESTED', 'REJECTED']) {
      assert.equal(stageDecisionCheck(chair, 'BOARD', d, facts).ok, true, d);
      assert.equal(stageDecisionCheck(office, 'BOARD', d, facts).ok, false, d);
    }
    assert.equal(stageDecisionCheck(user('INSTITUTION_ADMIN'), 'BOARD', 'APPROVED', facts).ok, false);
    assert.equal(stageDecisionCheck(user('GLOBAL_ADMIN'), 'BOARD', 'APPROVED', facts).ok, false);
    assert.equal(stageDecisionCheck(reviewer, 'BOARD', 'APPROVED', facts).ok, false);
    assert.equal(stageDecisionCheck(researcher, 'BOARD', 'APPROVED', facts).ok, false);
  });

  it('the research office records the verdict only when there is no active Head of Ethics', () => {
    const facts = { ...same, institutionHasChair: false };
    assert.equal(stageDecisionCheck(office, 'BOARD', 'APPROVED', facts).ok, true);
    assert.equal(stageDecisionCheck(office, 'BOARD', 'APPROVED', { ...facts, sharesTenant: false }).ok, false);
    assert.equal(stageDecisionCheck(reviewer, 'BOARD', 'APPROVED', facts).ok, false);
  });

  it('nobody records a verdict on their own protocol, or for another institution', () => {
    assert.equal(canRecordBoardVerdict(chair, { sharesTenant: true, isApplicant: true }), false);
    assert.equal(canRecordBoardVerdict(chair, { sharesTenant: false }), false);
    assert.equal(canRecordBoardVerdict(office, { sharesTenant: true, isApplicant: true }), false);
  });

  it('screening is the research office\'s, and it cannot hand down the board\'s verdict', () => {
    assert.equal(stageDecisionCheck(office, 'SCREENING', 'APPROVED', { ...same, boardAhead: true }).ok, true);
    assert.equal(stageDecisionCheck(office, 'SCREENING', 'REVISION_REQUESTED', { ...same, boardAhead: true }).ok, true);
    assert.equal(stageDecisionCheck(office, 'SCREENING', 'REJECTED', { ...same, boardAhead: true }).ok, false);
    assert.equal(stageDecisionCheck(office, 'SCREENING', 'CONDITIONAL_APPROVAL', { ...same, boardAhead: true }).ok, false);
    assert.equal(stageDecisionCheck(office, 'VERIFICATION', 'REJECTED', { ...same, boardAhead: false }).ok, true);
    assert.equal(stageDecisionCheck(chair, 'SCREENING', 'APPROVED', same).ok, false);
    assert.equal(stageDecisionCheck(office, 'SCREENING', 'APPROVED', { sharesTenant: false }).ok, false);
    assert.equal(stageDecisionCheck(office, 'SCREENING', 'APPROVED', { sharesTenant: true, isApplicant: true }).ok, false);
  });
});

describe('assigning reviewers', () => {
  it('the research office or Head of Ethics of the institution, never the applicant', () => {
    assert.equal(canManageEthicsReviewers(office, same), true);
    assert.equal(canManageEthicsReviewers(user('INSTITUTION_ADMIN'), same), true);
    assert.equal(canManageEthicsReviewers(chair, same), true);
    assert.equal(canManageEthicsReviewers(user('GLOBAL_ADMIN'), { sharesTenant: false }), true);
    assert.equal(canManageEthicsReviewers(chair, { sharesTenant: false }), false);
    assert.equal(canManageEthicsReviewers(office, { sharesTenant: true, isApplicant: true }), false);
    assert.equal(canManageEthicsReviewers(reviewer, same), false);
    assert.equal(canManageEthicsReviewers(researcher, same), false);
  });

  it('only active Ethics Reviewers or Heads of Ethics of the applicant\'s institution', () => {
    const r = { id: 'r1', accountType: 'ETHICS_REVIEWER', status: 'ACTIVE', deletedAt: null, tenantId: 'inst-A' };
    const ctx = { tenantId: 'inst-A', applicantId: 'app-owner', existing: [] };
    assert.equal(assignableReviewer(r, ctx).ok, true);
    assert.equal(assignableReviewer({ ...r, accountType: 'ETHICS_CHAIR' }, ctx).ok, true);
    assert.equal(assignableReviewer({ ...r, accountType: 'RESEARCHER' }, ctx).ok, false);
    assert.equal(assignableReviewer({ ...r, status: 'SUSPENDED' }, ctx).ok, false);
    assert.equal(assignableReviewer({ ...r, deletedAt: new Date() }, ctx).ok, false);
    assert.equal(assignableReviewer({ ...r, tenantId: 'inst-B' }, ctx).ok, false);
    assert.equal(assignableReviewer({ ...r, id: 'app-owner' }, ctx).ok, false);
    assert.equal(assignableReviewer(r, { ...ctx, existing: [{ reviewerId: 'r1', status: 'ACCEPTED' }] }).ok, false);
    assert.equal(assignableReviewer(r, { ...ctx, existing: [{ reviewerId: 'r1', status: 'DECLINED' }] }).ok, true, 'can be asked again after declining');
    assert.equal(assignableReviewer(null, ctx).ok, false);
  });

  it('due dates default to 14 days and must be in the future', () => {
    const now = new Date('2026-12-04T12:00:00Z');
    assert.equal(parseDueDate(undefined, now).date.toISOString(), '2026-12-18T12:00:00.000Z');
    assert.equal(parseDueDate('2026-12-04', now).ok, true, 'today means end of today');
    assert.equal(parseDueDate('2026-12-03', now).ok, false);
    assert.equal(parseDueDate('not a date', now).ok, false);
  });
});

describe('a reviewer\'s review', () => {
  it('moves through accept, save and submit; withdraw and reassign are for managers', () => {
    assert.equal(transitionCheck('accept', { status: 'PENDING' }).ok, true);
    assert.equal(transitionCheck('accept', { status: 'ACCEPTED' }).ok, false);
    assert.equal(transitionCheck('submit', { status: 'PENDING' }).ok, false, 'accept (and declare no conflict) first');
    assert.equal(transitionCheck('submit', { status: 'ACCEPTED' }).by, 'reviewer');
    assert.equal(transitionCheck('save', { status: 'SUBMITTED' }).ok, false, 'a submitted review is final');
    assert.equal(transitionCheck('withdraw', { status: 'SUBMITTED' }).ok, false);
    assert.equal(transitionCheck('withdraw', { status: 'ACCEPTED' }).by, 'manager');
    assert.equal(transitionCheck('reassign', { status: 'DECLINED' }).ok, true);
    assert.equal(transitionCheck('explode', { status: 'PENDING' }).ok, false);
  });

  it('keeps only known sections, ratings and recommendations', () => {
    const c = cleanReviewInput({ ratings: { scientific: 'SATISFACTORY', consent: 'GREAT', other: 'SATISFACTORY' }, recommendation: 'MAYBE', commentsToResearcher: '  fix  ', confidentialComments: 5 });
    assert.deepEqual(c.ratings, { scientific: 'SATISFACTORY' });
    assert.equal(c.recommendation, null);
    assert.equal(c.commentsToResearcher, 'fix');
    assert.equal(c.confidentialComments, null);
  });

  it('submits only with no conflict, every section rated, a recommendation and comments', () => {
    const ok = { conflictOfInterest: false, ratings: allRated, recommendation: 'APPROVE' };
    assert.equal(validateReviewSubmission(ok).ok, true);
    assert.equal(validateReviewSubmission({ ...ok, conflictOfInterest: null }).ok, false);
    assert.equal(validateReviewSubmission({ ...ok, ratings: { scientific: 'SATISFACTORY' } }).ok, false);
    assert.equal(validateReviewSubmission({ ...ok, recommendation: null }).ok, false);
    assert.equal(validateReviewSubmission({ ...ok, recommendation: 'MINOR_REVISIONS' }).ok, false);
    assert.equal(validateReviewSubmission({ ...ok, recommendation: 'MINOR_REVISIONS', commentsToResearcher: 'Clarify consent.' }).ok, true);
  });
});

describe('who sees what', () => {
  const a = (n, extra = {}) => ({
    id: `a${n}`, versionId: 'v1', reviewerId: `r${n}`, reviewer: { id: `r${n}`, givenName: 'Rev', familyName: `${n}`, email: `r${n}@x` },
    assignedBy: { id: 'o', givenName: 'Office', familyName: 'Person' }, status: 'SUBMITTED', recommendation: 'MINOR_REVISIONS',
    ratings: allRated, commentsToResearcher: `Comment ${n}`, confidentialComments: `Secret ${n}`, submittedAt: `2026-12-0${n}T00:00:00Z`, ...extra,
  });

  it('researchers never see reviewer identities or confidential comments', () => {
    const view = applicantReviewView([a(2), a(1), a(3, { status: 'ACCEPTED' }), a(4, { commentsToResearcher: '' })]);
    assert.deepEqual(view.map((x) => x.label), ['Reviewer 1', 'Reviewer 2']);
    assert.deepEqual(view.map((x) => x.comments), ['Comment 1', 'Comment 2']);
    const text = JSON.stringify(view);
    assert.doesNotMatch(text, /Secret|Rev |r1@x|"r1"|MINOR_REVISIONS|SATISFACTORY/);
  });

  it('staff see the whole review; a reviewer sees their own without who assigned it', () => {
    const s = staffAssignmentView(a(1));
    assert.equal(s.confidentialComments, 'Secret 1');
    assert.equal(s.reviewer.name, 'Rev 1');
    assert.equal(s.recommendationLabel, 'Minor revisions');
    assert.equal(reviewerAssignmentView(a(1)).assignedBy, undefined);
  });
});

describe('board verdict fields', () => {
  const now = new Date('2026-12-04T12:00:00Z');
  it('needs the consolidated letter; meeting date and minutes are recorded', () => {
    assert.equal(validateBoardVerdict({}, now).ok, false);
    const v = validateBoardVerdict({ letter: ' Dear Dr X ', meetingDate: '2026-12-01', minutesReference: 'EB/2026/12' }, now);
    assert.equal(v.ok, true);
    assert.equal(v.verdict.letter, 'Dear Dr X');
    assert.equal(v.verdict.minutesReference, 'EB/2026/12');
    assert.equal(v.verdict.meetingDate.toISOString().slice(0, 10), '2026-12-01');
    assert.equal(validateBoardVerdict({ letter: 'x', meetingDate: '2027-02-01' }, now).ok, false, 'not in the future');
    assert.equal(validateBoardVerdict({ letter: 'x', meetingDate: 'soon' }, now).ok, false);
  });
});

/* ----------------------------------------------------------- database side */

/** A tiny in-memory stand-in for the Prisma calls the ethics review code makes. */
function fakeDb({ assignments = [], versions = [], users = {}, apps = {} } = {}) {
  const notifications = [];
  const db = {
    notifications,
    assignments,
    versions,
    user: {
      findUnique: async ({ where }) => users[where.id] || null,
      findMany: async ({ where }) => Object.values(users).filter((u) => u.accountType === where.accountType && u.status === 'ACTIVE'
        && where.OR.some((c) => c.secondaryInstitutionId === u.secondaryInstitutionId)),
    },
    ethicsWorkflowConfig: { findUnique: async () => null },
    ethicsProtocolVersion: {
      findMany: async ({ where }) => versions.filter((v) => v.ethicsApplicationId === where.ethicsApplicationId),
      update: async ({ where, data }) => Object.assign(versions.find((v) => v.id === where.id), data),
    },
    ethicsApplication: { update: async ({ where, data }) => Object.assign(apps[where.id], data) },
    ethicsReviewAssignment: {
      findMany: async ({ where }) => assignments.filter((a) => (!where.versionId || a.versionId === where.versionId)
        && (!where.ethicsApplicationId || a.ethicsApplicationId === where.ethicsApplicationId)),
      count: async ({ where }) => assignments.filter((a) => a.ethicsApplicationId === where.ethicsApplicationId
        && a.reviewerId === where.reviewerId && where.status.in.includes(a.status)).length,
    },
    ethicsReview: { updateMany: async () => ({}) },
    notification: { create: async ({ data }) => { notifications.push(data); return data; } },
    $transaction: async (ops) => Promise.all(ops),
  };
  return db;
}

describe('isAssignedEthicsReviewer', () => {
  const owners = { owner: { id: 'owner', secondaryInstitutionId: 'inst-A' } };
  const app = { id: 'eth-1', userId: 'owner' };
  const rev = { id: 'rev-1', accountType: 'ETHICS_REVIEWER', secondaryInstitutionId: 'inst-A' };

  it('active assignments give the reviewer access; declined and withdrawn do not', async () => {
    for (const [status, expected] of [['PENDING', true], ['ACCEPTED', true], ['SUBMITTED', true], ['DECLINED', false], ['WITHDRAWN', false]]) {
      const db = fakeDb({ users: owners, assignments: [{ ethicsApplicationId: 'eth-1', reviewerId: 'rev-1', status }] });
      assert.equal(await isAssignedEthicsReviewer(db, rev, app), expected, status);
      assert.equal(await canAccessEthicsApplication(db, rev, app), expected, status);
    }
  });

  it('an assignment does not reach across institutions', async () => {
    const db = fakeDb({ users: owners, assignments: [{ ethicsApplicationId: 'eth-1', reviewerId: 'rev-1', status: 'ACCEPTED' }] });
    assert.equal(await canAccessEthicsApplication(db, { ...rev, secondaryInstitutionId: 'inst-B' }, app), false);
  });

  it('other protocols stay closed', async () => {
    const db = fakeDb({ users: owners, assignments: [{ ethicsApplicationId: 'eth-2', reviewerId: 'rev-1', status: 'ACCEPTED' }] });
    assert.equal(await canAccessEthicsApplication(db, rev, app), false);
  });
});

describe('advanceReviewStageIfComplete', () => {
  const setup = (statuses, { chairActive = true } = {}) => {
    const app = { id: 'eth-1', userId: 'owner', title: 'Malaria study', status: 'UNDER_REVIEW' };
    const stages = buildStages(DEFAULT_ROUTES, 'INITIAL').map((s, i) => ({ ...s, state: i === 0 ? 'DONE' : i === 1 ? 'CURRENT' : 'PENDING' }));
    const version = { id: 'v1', ethicsApplicationId: 'eth-1', kind: 'INITIAL', status: 'IN_REVIEW', versionMajor: 1, versionMinor: 0, renewalSeq: 0, stages, currentStage: 1, submittedAt: new Date('2026-11-01') };
    const users = {
      owner: { id: 'owner', secondaryInstitutionId: 'inst-A' },
      chair: { id: 'chair', accountType: 'ETHICS_CHAIR', status: chairActive ? 'ACTIVE' : 'SUSPENDED', secondaryInstitutionId: 'inst-A' },
    };
    const assignments = statuses.map((status, i) => ({ id: `a${i}`, ethicsApplicationId: 'eth-1', versionId: 'v1', reviewerId: `r${i}`, assignedById: 'office', status }));
    return { app, version, db: fakeDb({ assignments, versions: [version], users, apps: { 'eth-1': app } }) };
  };

  it('waits while any assigned review is outstanding', async () => {
    const { app, version, db } = setup(['SUBMITTED', 'ACCEPTED']);
    assert.equal(await advanceReviewStageIfComplete(db, app), null);
    assert.equal(version.stages[1].state, 'CURRENT');
    assert.equal(db.notifications.length, 0);
  });

  it('passes the stage on the last submission and tells the Head of Ethics', async () => {
    const { app, version, db } = setup(['SUBMITTED', 'SUBMITTED', 'DECLINED']);
    const result = await advanceReviewStageIfComplete(db, app);
    assert.equal(result.outcome, 'ADVANCED');
    assert.equal(version.stages[1].state, 'DONE');
    assert.equal(version.stages[1].decidedByName, 'Assigned reviewers', 'no reviewer names on the stage the researcher sees');
    assert.equal(version.stages[2].state, 'CURRENT');
    assert.equal(version.status, 'IN_REVIEW', 'the board still has to decide');
    assert.deepEqual(db.notifications.map((n) => [n.userId, n.type]), [['chair', 'ETHICS_REVIEWED']]);
  });

  it('without an active Head of Ethics, tells whoever assigned the reviews', async () => {
    const { app, db } = setup(['SUBMITTED'], { chairActive: false });
    await advanceReviewStageIfComplete(db, app);
    assert.deepEqual(db.notifications.map((n) => n.userId), ['office']);
  });

  it('does nothing outside a reviewer stage', async () => {
    const { app, version, db } = setup(['SUBMITTED']);
    version.stages = version.stages.map((s, i) => ({ ...s, state: i === 2 ? 'CURRENT' : 'DONE' }));
    assert.equal(await advanceReviewStageIfComplete(db, app), null);
  });
});
