/**
 * The /reviewer dashboard (#219): how an ethics committee member's assignments and the
 * Head of Ethics's board queue are grouped. Pure: no database.
 */

import { OPEN_STATUSES, versionLabel } from './ethics-versions.js';
import {
  ASSIGNMENT_STATUS_LABELS,
  RECOMMENDATION_LABELS,
  currentStage,
  isActiveAssignment,
  reviewProgress,
  routeHasPendingReview,
} from './ethics-review.js';

/** An open review due within this many days is "due soon". */
export const DUE_SOON_DAYS = 3;
const DAY = 24 * 60 * 60 * 1000;

/** OVERDUE, DUE_SOON or null. Only reviews still to be done have a due state. */
export function dueState(a, now = new Date()) {
  if (!a?.dueDate || !['PENDING', 'ACCEPTED'].includes(a.status)) return null;
  const due = new Date(a.dueDate).getTime();
  if (Number.isNaN(due)) return null;
  if (due < now.getTime()) return 'OVERDUE';
  if (due - now.getTime() <= DUE_SOON_DAYS * DAY) return 'DUE_SOON';
  return null;
}

/** Whole days until the due date (negative when overdue), or null. */
export function daysUntilDue(a, now = new Date()) {
  if (!a?.dueDate) return null;
  const due = new Date(a.dueDate).getTime();
  if (Number.isNaN(due)) return null;
  return Math.ceil((due - now.getTime()) / DAY);
}

const versionOpen = (a) => !a?.version || OPEN_STATUSES.includes(a.version.status);

/**
 * Where an assignment sits on the reviewer's dashboard:
 *   TO_ACCEPT    awaiting the reviewer's response
 *   IN_PROGRESS  accepted, review not yet submitted
 *   COMPLETED    review submitted
 *   HISTORY      declined, withdrawn, or the version left review before the reviewer finished
 */
export function assignmentBucket(a) {
  if (a?.status === 'SUBMITTED') return 'COMPLETED';
  if (!versionOpen(a)) return 'HISTORY';
  if (a?.status === 'PENDING') return 'TO_ACCEPT';
  if (a?.status === 'ACCEPTED') return 'IN_PROGRESS';
  return 'HISTORY';
}

/** One assignment as the dashboard lists it (the reviewer's own; no other reviewers' work). */
export function dashboardAssignment(a, now = new Date()) {
  const app = a.ethicsApplication || {};
  return {
    id: a.id,
    applicationId: a.ethicsApplicationId,
    versionId: a.versionId,
    status: a.status,
    statusLabel: ASSIGNMENT_STATUS_LABELS[a.status] || a.status,
    bucket: assignmentBucket(a),
    dueDate: a.dueDate || null,
    dueState: dueState(a, now),
    daysUntilDue: ['PENDING', 'ACCEPTED'].includes(a.status) ? daysUntilDue(a, now) : null,
    draftSavedAt: a.draftSavedAt || null,
    submittedAt: a.submittedAt || null,
    respondedAt: a.respondedAt || null,
    recommendation: a.recommendation || null,
    recommendationLabel: a.recommendation ? RECOMMENDATION_LABELS[a.recommendation] || a.recommendation : null,
    declineReason: a.declineReason || null,
    withdrawReason: a.withdrawReason || null,
    createdAt: a.createdAt || null,
    application: {
      id: app.id || a.ethicsApplicationId,
      title: app.title || 'Untitled protocol',
      referenceNumber: app.referenceNumber || null,
      principalInvestigator: app.principalInvestigator || null,
      department: app.department || null,
    },
    version: a.version ? { id: a.version.id, label: versionLabel(a.version), kind: a.version.kind, status: a.version.status } : null,
  };
}

const byDue = (x, y) => new Date(x.dueDate || 8.64e15) - new Date(y.dueDate || 8.64e15);
const byRecent = (key) => (x, y) => new Date(y[key] || y.createdAt || 0) - new Date(x[key] || x.createdAt || 0);

/**
 * A reviewer's assignments grouped for the dashboard. dueSoon lists the open reviews
 * (to accept or in progress) that are overdue or due within DUE_SOON_DAYS.
 */
export function groupReviewerAssignments(assignments = [], now = new Date()) {
  const rows = assignments.map((a) => dashboardAssignment(a, now));
  const toAccept = rows.filter((r) => r.bucket === 'TO_ACCEPT').sort(byDue);
  const inProgress = rows.filter((r) => r.bucket === 'IN_PROGRESS').sort(byDue);
  const dueSoon = [...toAccept, ...inProgress].filter((r) => r.dueState).sort(byDue);
  const completed = rows.filter((r) => r.bucket === 'COMPLETED').sort(byRecent('submittedAt'));
  const history = rows.filter((r) => r.bucket === 'HISTORY').sort(byRecent('respondedAt'));
  return {
    toAccept,
    inProgress,
    dueSoon,
    completed,
    history,
    counts: {
      toAccept: toAccept.length,
      inProgress: inProgress.length,
      overdue: dueSoon.filter((r) => r.dueState === 'OVERDUE').length,
      dueSoon: dueSoon.length,
      completed: completed.length,
      history: history.length,
    },
  };
}

/* ------------------------------------------------------------------- board */

/**
 * Where an open protocol version sits in the Head of Ethics's board area:
 *   READY_FOR_VERDICT   the Ethics Board stage is current
 *   AWAITING_REVIEWERS  a reviewer stage is current or ahead and nobody is assigned
 *   WITH_REVIEWERS      reviewers are assigned and the board stage has not come yet
 *   null                nothing for the board (e.g. a route without reviewer or board stages)
 */
export function boardBucket(version, assignments = []) {
  if (!version || !OPEN_STATUSES.includes(version.status)) return null;
  const { type } = currentStage(version);
  if (type === 'BOARD') return 'READY_FOR_VERDICT';
  const onVersion = assignments.filter((a) => !a.versionId || a.versionId === version.id);
  const active = onVersion.filter(isActiveAssignment);
  if (active.length && (type === 'REVIEW' || routeHasPendingReview(version))) return 'WITH_REVIEWERS';
  if (routeHasPendingReview(version)) return 'AWAITING_REVIEWERS';
  return null;
}

/** One open version as the board area lists it. */
export function boardItem(version, now = new Date()) {
  const app = version.ethicsApplication || {};
  const assignments = (version.assignments || []).filter((a) => !a.versionId || a.versionId === version.id);
  const { index, stage, type } = currentStage(version);
  const progress = reviewProgress(assignments);
  const open = assignments.filter((a) => ['PENDING', 'ACCEPTED'].includes(a.status));
  return {
    applicationId: version.ethicsApplicationId || app.id,
    versionId: version.id,
    versionLabel: versionLabel(version),
    kind: version.kind,
    bucket: boardBucket(version, assignments),
    stage: stage ? { index, name: stage.name, type, of: version.stages.length } : null,
    submittedAt: version.submittedAt || version.createdAt || null,
    progress,
    overdue: open.filter((a) => dueState(a, now) === 'OVERDUE').length,
    application: {
      id: app.id || version.ethicsApplicationId,
      title: app.title || 'Untitled protocol',
      referenceNumber: app.referenceNumber || null,
      principalInvestigator: app.principalInvestigator || null,
      department: app.department || null,
    },
  };
}

/** Open versions of the institution's protocols, grouped for the board area. */
export function groupBoard(versions = [], now = new Date()) {
  const items = versions.map((v) => boardItem(v, now)).filter((i) => i.bucket);
  const oldestFirst = (x, y) => new Date(x.submittedAt || 0) - new Date(y.submittedAt || 0);
  const pick = (b) => items.filter((i) => i.bucket === b).sort(oldestFirst);
  const awaitingReviewers = pick('AWAITING_REVIEWERS');
  const withReviewers = pick('WITH_REVIEWERS');
  const readyForVerdict = pick('READY_FOR_VERDICT');
  return {
    awaitingReviewers,
    withReviewers,
    readyForVerdict,
    counts: { awaitingReviewers: awaitingReviewers.length, withReviewers: withReviewers.length, readyForVerdict: readyForVerdict.length },
  };
}

/** A recorded board verdict as the "Decided" list shows it. */
export function decidedItem(review) {
  const app = review.ethicsApplication || {};
  return {
    id: review.id,
    applicationId: review.ethicsApplicationId,
    versionId: review.versionId || null,
    decision: review.decision,
    meetingDate: review.meetingDate || null,
    minutesReference: review.minutesReference || null,
    recordedBy: review.reviewerName || null,
    decidedAt: review.reviewDate || review.createdAt || null,
    application: {
      id: app.id || review.ethicsApplicationId,
      title: app.title || 'Untitled protocol',
      referenceNumber: app.referenceNumber || null,
      principalInvestigator: app.principalInvestigator || null,
    },
  };
}
