import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ensureProposalInReviewPipeline } from '../src/lib/proposal-review-pipeline.js';
import { readFileSync } from 'node:fs';

/** Minimal in-memory client: one proposal, its tracking and stage progress. */
function fakeClient({ status, tracking = true }) {
  const db = {
    proposal: { id: 'p1', status, institutionId: 'i1' },
    tracking: tracking ? { id: 't1', proposalId: 'p1', currentStageId: 's1', overallStatus: 'IN_PROGRESS' } : null,
    progress: tracking ? [{ id: 'g1', trackingId: 't1', stageId: 's1', status: 'DEFERRED', stage: { id: 's1', order: 1 } }] : [],
    created: 0,
  };
  const client = {
    proposal: {
      findUnique: async () => ({ ...db.proposal }),
      update: async ({ data }) => Object.assign(db.proposal, data),
    },
    proposalReviewTracking: {
      findUnique: async ({ include } = {}) => (db.tracking ? { ...db.tracking, ...(include ? { pipeline: { stages: [] }, stageProgress: db.progress } : {}) } : null),
      update: async ({ data }) => Object.assign(db.tracking, data),
      create: async () => { db.created += 1; db.tracking = { id: 't2' }; return db.tracking; },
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

describe('review pipeline: a revision request stays a revision request', () => {
  it('reading the current stage passes the proposal\'s own status (the reviewers panel)', () => {
    const src = readFileSync('src/lib/proposal-review-comms.js', 'utf8');
    assert.match(src, /ensureProposalInReviewPipeline\(client, proposalId, \{ status: proposal\?\.status \|\| 'DRAFT' \}\)/);
  });

  it('ensuring the pipeline with the proposal\'s own status changes nothing', async () => {
    const { client, db } = fakeClient({ status: 'REVISION_REQUESTED' });
    await ensureProposalInReviewPipeline(client, 'p1', { status: 'REVISION_REQUESTED' });
    assert.equal(db.proposal.status, 'REVISION_REQUESTED');
  });

  it('resubmitting reopens the deferred stage and moves it into review', async () => {
    const { client, db } = fakeClient({ status: 'REVISION_REQUESTED' });
    await ensureProposalInReviewPipeline(client, 'p1', { status: 'UNDER_REVIEW' });
    assert.equal(db.proposal.status, 'UNDER_REVIEW');
    assert.equal(db.progress[0].status, 'IN_PROGRESS');
  });

  it('a read never starts a pipeline for a draft', async () => {
    const { client, db } = fakeClient({ status: 'DRAFT', tracking: false });
    const out = await ensureProposalInReviewPipeline(client, 'p1', { status: 'DRAFT' });
    assert.equal(out, null);
    assert.equal(db.created, 0);
    assert.equal(db.proposal.status, 'DRAFT');
  });
});
