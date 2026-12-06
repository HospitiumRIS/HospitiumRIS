import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { proposalNextStep, summarizeReview } from '../src/lib/proposal-next-step.js';

const NOW = new Date('2026-12-10T09:00:00Z');
const tracking = (progress = {}, stage = {}) => ({
  currentStageId: 's1',
  currentStageOrder: 1,
  overallStatus: 'IN_PROGRESS',
  pipeline: { stages: [{ id: 's1', name: 'Administrative Review', order: 1, ...stage }, { id: 's2', name: 'Scientific Review', order: 2 }] },
  stageProgress: [{ stageId: 's1', status: 'IN_PROGRESS', startedAt: '2026-12-03T08:00:00Z', assignedReviewers: [], completedReviewers: [], ...progress }],
});

describe("what's next on a proposal (#231)", () => {
  it('summarises the current stage with a due date from the stage length', () => {
    const r = summarizeReview(tracking({ assignedReviewers: ['a@x', 'b@x'] }, { daysToComplete: 15 }));
    assert.equal(r.stageName, 'Administrative Review');
    assert.equal(r.reviewersAssigned, 2);
    assert.equal(r.dueAt, '2026-12-18T08:00:00.000Z');
    assert.equal(summarizeReview(null), null);
  });

  it('in review with the office: who has it and since when', () => {
    const review = summarizeReview(tracking());
    assert.equal(proposalNextStep({ status: 'UNDER_REVIEW' }, { review, now: NOW }).text, 'With the research office since 3 Dec');
    assert.equal(proposalNextStep({ status: 'UNDER_REVIEW' }, { review, audience: 'institution', now: NOW }).text, 'Waiting for your review (Administrative Review) since 3 Dec');
  });

  it('with reviewers: count and due date, overdue flagged', () => {
    const due = summarizeReview(tracking({ assignedReviewers: ['a', 'b'] }, { daysToComplete: 15 }));
    const n = proposalNextStep({ status: 'UNDER_REVIEW' }, { review: due, now: NOW });
    assert.equal(n.text, 'With 2 reviewers · due 18 Dec');
    assert.equal(n.who, 'reviewers');
    const late = proposalNextStep({ status: 'UNDER_REVIEW' }, { review: due, now: new Date('2026-12-20') });
    assert.equal(late.text, 'With 2 reviewers · overdue since 18 Dec');
    assert.equal(late.tone, 'danger');
    const noDue = summarizeReview(tracking({ assignedReviewers: ['a'], completedReviewers: [] }));
    assert.equal(proposalNextStep({ status: 'UNDER_REVIEW' }, { review: noDue, now: NOW }).text, 'With 1 reviewer since 3 Dec');
  });

  it('all reviews in: the office decides', () => {
    const r = summarizeReview(tracking({ assignedReviewers: ['a', 'b'], completedReviewers: ['a', 'b'] }));
    assert.equal(proposalNextStep({ status: 'UNDER_REVIEW' }, { review: r, audience: 'institution' }).text, 'Reviews in (2 of 2) · record a decision');
  });

  it('revisions requested: counts the changes and links to them', () => {
    const latestVersion = { status: 'REVISION_REQUESTED', decidedAt: '2026-12-06T20:40:00Z', decision: { requirements: '1. Objectives\n2. Methods\n3. Abstract' } };
    const r = proposalNextStep({ status: 'REVISION_REQUESTED' }, { latestVersion });
    assert.equal(r.text, 'Revisions requested: 3 changes · respond and resubmit');
    assert.equal(r.link, 'comments');
    assert.equal(proposalNextStep({ status: 'REVISION_REQUESTED' }, { latestVersion, audience: 'institution' }).text, 'With the researcher since 6 Dec · 3 changes requested');
  });

  it('approved: next step follows grant tracking', () => {
    const approved = (g, extra = {}) => proposalNextStep({ status: 'APPROVED', grantTrackingStatus: g, ...extra }).text;
    assert.equal(approved('NOT_APPLIED'), 'Approved · next: record the grant outcome');
    assert.equal(approved('APPLIED', { grantAppliedOn: '2026-11-02' }), 'Approved · grant outcome pending since 2 Nov');
    assert.equal(approved('AWARDED', { projectStatus: 'On Hold' }), 'Grant awarded · project on hold');
    assert.equal(approved('REJECTED'), 'Approved · grant not awarded');
  });

  it('drafts and rejections', () => {
    assert.equal(proposalNextStep({ status: 'DRAFT' }).text, 'Draft · submit it when it is ready');
    assert.equal(proposalNextStep({ status: 'REJECTED' }, { latestVersion: { decidedAt: '2026-12-01' } }).text, 'Not approved on 1 Dec');
  });
});
