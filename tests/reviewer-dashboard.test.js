import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_ROUTES, buildStages } from '../src/lib/ethics-versions.js';
import {
  assignmentBucket,
  boardBucket,
  boardItem,
  daysUntilDue,
  decidedItem,
  dueState,
  groupBoard,
  groupReviewerAssignments,
} from '../src/lib/reviewer-dashboard.js';

const NOW = new Date('2026-12-05T09:00:00Z');
const DAY = 86400000;
const inDays = (n) => new Date(NOW.getTime() + n * DAY);
const openV = { id: 'v1', status: 'IN_REVIEW', versionMajor: 1, versionMinor: 0, renewalSeq: 0, kind: 'INITIAL' };
const closedV = { ...openV, id: 'v0', status: 'RETURNED' };
const asg = (id, status, extra = {}) => ({
  id, status, versionId: 'v1', ethicsApplicationId: 'app1', reviewerId: 'r1', createdAt: inDays(-5),
  version: openV, ethicsApplication: { id: 'app1', title: 'Malaria study', referenceNumber: 'ETH-1', principalInvestigator: 'Dr A' },
  ...extra,
});

/** A version at the given stage of the default initial route. */
function atStage(index, extra = {}) {
  const stages = buildStages(DEFAULT_ROUTES, 'INITIAL').map((s, i) => ({ ...s, state: i < index ? 'DONE' : i === index ? 'CURRENT' : 'PENDING' }));
  return { ...openV, id: `v-${index}`, ethicsApplicationId: 'app1', stages, currentStage: index, submittedAt: inDays(-index), ethicsApplication: { id: 'app1', title: 'T' }, ...extra };
}

describe('reviewer dashboard: due dates (#219)', () => {
  it('open reviews past their due date are overdue, within three days due soon', () => {
    assert.equal(dueState(asg('a', 'PENDING', { dueDate: inDays(-1) }), NOW), 'OVERDUE');
    assert.equal(dueState(asg('a', 'ACCEPTED', { dueDate: inDays(2) }), NOW), 'DUE_SOON');
    assert.equal(dueState(asg('a', 'ACCEPTED', { dueDate: inDays(10) }), NOW), null);
  });
  it('submitted, declined and withdrawn reviews have no due state', () => {
    for (const s of ['SUBMITTED', 'DECLINED', 'WITHDRAWN']) assert.equal(dueState(asg('a', s, { dueDate: inDays(-3) }), NOW), null);
    assert.equal(dueState(asg('a', 'PENDING'), NOW), null);
  });
  it('counts whole days to the due date', () => {
    assert.equal(daysUntilDue({ dueDate: inDays(2.5) }, NOW), 3);
    assert.equal(daysUntilDue({ dueDate: inDays(-1.5) }, NOW), -1);
    assert.equal(daysUntilDue({}, NOW), null);
  });
});

describe('reviewer dashboard: grouping a reviewer\'s assignments (#219)', () => {
  it('buckets by status, and a version that left review closes unfinished reviews', () => {
    assert.equal(assignmentBucket(asg('a', 'PENDING')), 'TO_ACCEPT');
    assert.equal(assignmentBucket(asg('a', 'ACCEPTED')), 'IN_PROGRESS');
    assert.equal(assignmentBucket(asg('a', 'SUBMITTED')), 'COMPLETED');
    assert.equal(assignmentBucket(asg('a', 'DECLINED')), 'HISTORY');
    assert.equal(assignmentBucket(asg('a', 'WITHDRAWN')), 'HISTORY');
    assert.equal(assignmentBucket(asg('a', 'ACCEPTED', { version: closedV })), 'HISTORY');
    assert.equal(assignmentBucket(asg('a', 'SUBMITTED', { version: closedV })), 'COMPLETED');
  });

  it('groups, sorts by due date and lists overdue and due-soon reviews', () => {
    const g = groupReviewerAssignments([
      asg('late', 'PENDING', { dueDate: inDays(-2) }),
      asg('soon', 'ACCEPTED', { dueDate: inDays(1) }),
      asg('later', 'ACCEPTED', { dueDate: inDays(12) }),
      asg('first', 'ACCEPTED', { dueDate: inDays(5) }),
      asg('done', 'SUBMITTED', { submittedAt: inDays(-1), recommendation: 'MINOR_REVISIONS' }),
      asg('no', 'DECLINED', { declineReason: 'Travelling' }),
    ], NOW);
    assert.deepEqual(g.toAccept.map((r) => r.id), ['late']);
    assert.deepEqual(g.inProgress.map((r) => r.id), ['soon', 'first', 'later']);
    assert.deepEqual(g.dueSoon.map((r) => r.id), ['late', 'soon']);
    assert.deepEqual(g.completed.map((r) => r.id), ['done']);
    assert.deepEqual(g.history.map((r) => r.id), ['no']);
    assert.deepEqual(g.counts, { toAccept: 1, inProgress: 3, overdue: 1, dueSoon: 2, completed: 1, history: 1 });
    assert.equal(g.completed[0].recommendationLabel, 'Minor revisions');
    assert.equal(g.toAccept[0].version.label, 'v1.0');
    assert.equal(g.toAccept[0].application.title, 'Malaria study');
  });

  it('never carries other reviewers\' work or the assigner', () => {
    const [row] = groupReviewerAssignments([asg('a', 'SUBMITTED', { confidentialComments: 'secret', assignedBy: { id: 'x' } })], NOW).completed;
    assert.equal('confidentialComments' in row, false);
    assert.equal('assignedBy' in row, false);
  });
});

describe('reviewer dashboard: the Ethics Board area (#219)', () => {
  it('a version at screening or the reviewer stage with nobody assigned awaits reviewers', () => {
    assert.equal(boardBucket(atStage(0), []), 'AWAITING_REVIEWERS');
    assert.equal(boardBucket(atStage(1), []), 'AWAITING_REVIEWERS');
  });
  it('declined and withdrawn assignments do not count as reviewers', () => {
    assert.equal(boardBucket(atStage(1), [{ versionId: 'v-1', status: 'DECLINED' }, { versionId: 'v-1', status: 'WITHDRAWN' }]), 'AWAITING_REVIEWERS');
  });
  it('with active assignments it is with reviewers; at the board stage it is ready for verdict', () => {
    assert.equal(boardBucket(atStage(1), [{ versionId: 'v-1', status: 'ACCEPTED' }]), 'WITH_REVIEWERS');
    assert.equal(boardBucket(atStage(0), [{ versionId: 'v-0', status: 'PENDING' }]), 'WITH_REVIEWERS');
    assert.equal(boardBucket(atStage(2), []), 'READY_FOR_VERDICT');
  });
  it('assignments on other versions do not count', () => {
    assert.equal(boardBucket(atStage(1), [{ versionId: 'old', status: 'SUBMITTED' }]), 'AWAITING_REVIEWERS');
  });
  it('closed versions and routes without reviewer or board stages are not on the board', () => {
    assert.equal(boardBucket({ ...atStage(2), status: 'APPROVED' }), null);
    const external = { ...openV, kind: 'EXTERNAL', stages: buildStages(DEFAULT_ROUTES, 'EXTERNAL') };
    assert.equal(boardBucket(external), null);
  });

  it('board items show progress, the stage and overdue reviews; groups are oldest first', () => {
    const withRev = atStage(1, {
      assignments: [
        { versionId: 'v-1', status: 'SUBMITTED' },
        { versionId: 'v-1', status: 'ACCEPTED', dueDate: inDays(-1) },
        { versionId: 'v-1', status: 'DECLINED' },
      ],
    });
    const item = boardItem(withRev, NOW);
    assert.equal(item.bucket, 'WITH_REVIEWERS');
    assert.deepEqual([item.progress.submitted, item.progress.active], [1, 2]);
    assert.equal(item.overdue, 1);
    assert.equal(item.stage.type, 'REVIEW');
    assert.equal(item.stage.of, 3);

    const older = atStage(2, { id: 'old', submittedAt: inDays(-30) });
    const newer = atStage(2, { id: 'new', submittedAt: inDays(-1) });
    const g = groupBoard([newer, withRev, older, atStage(0, { id: 'scr' })], NOW);
    assert.deepEqual(g.readyForVerdict.map((i) => i.versionId), ['old', 'new']);
    assert.deepEqual(g.counts, { awaitingReviewers: 1, withReviewers: 1, readyForVerdict: 2 });
  });

  it('decided items carry the verdict, meeting and minutes', () => {
    const d = decidedItem({ id: 'r', ethicsApplicationId: 'app1', decision: 'CONDITIONAL_APPROVAL', meetingDate: inDays(-2), minutesReference: 'M-12', reviewerName: 'Head', reviewDate: inDays(-1), ethicsApplication: { id: 'app1', title: 'T' } });
    assert.equal(d.decision, 'CONDITIONAL_APPROVAL');
    assert.equal(d.minutesReference, 'M-12');
    assert.equal(d.recordedBy, 'Head');
  });
});

describe('reviewer dashboard API (#219)', () => {
  const src = readFileSync('src/app/api/reviewer/ethics/route.js', 'utf8');
  it('checks the session and the account type, and lists only the user\'s own assignments', () => {
    assert.match(src, /sessionUser\(request\)/);
    assert.match(src, /isEthicsAccountType\(user\.accountType\)/);
    assert.match(src, /where: \{ reviewerId: user\.id \}/);
  });
  it('the board is for the Head of Ethics only and leaves out their own protocols', () => {
    assert.match(src, /isChair \? await boardFor\(user\) : null/);
    assert.match(src, /filter\(\(id\) => id !== user\.id\)/);
  });
});
