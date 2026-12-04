/**
 * Ethics review by assigned reviewers and the Ethics Board (#218). Pure: no database.
 *
 * A protocol version moves through typed stages (see stageType in ethics-versions.js):
 * the research office screens it, assigned Ethics Reviewers review it, and the Head of
 * Ethics records the Ethics Board's verdict. This module holds the rules: who may assign
 * reviewers, who may act on each stage, when the REVIEW stage is complete, how a review
 * is validated, and what each audience may see of the reviews.
 */

import { currentStageIndex, stageType } from './ethics-versions.js';

export const OFFICE_ACCOUNT_TYPES = ['RESEARCH_ADMIN', 'INSTITUTION_ADMIN', 'GLOBAL_ADMIN'];
/** Accounts that can be assigned a review: Ethics Reviewers, and the Head of Ethics. */
export const REVIEWER_ACCOUNT_TYPES = ['ETHICS_REVIEWER', 'ETHICS_CHAIR'];

export const ASSIGNMENT_STATUSES = ['PENDING', 'ACCEPTED', 'DECLINED', 'SUBMITTED', 'WITHDRAWN'];
/** Assignments that count towards the REVIEW stage (and give the reviewer access). */
export const ACTIVE_ASSIGNMENT_STATUSES = ['PENDING', 'ACCEPTED', 'SUBMITTED'];
export const ASSIGNMENT_STATUS_LABELS = {
  PENDING: 'Awaiting response',
  ACCEPTED: 'In progress',
  DECLINED: 'Declined',
  SUBMITTED: 'Submitted',
  WITHDRAWN: 'Withdrawn',
};

/** Sections every reviewer rates. */
export const REVIEW_SECTIONS = [
  { key: 'scientific', label: 'Scientific design and methodology' },
  { key: 'riskBenefit', label: 'Risks, benefits and their balance' },
  { key: 'participants', label: 'Participant selection and vulnerable groups' },
  { key: 'consent', label: 'Informed consent' },
  { key: 'dataProtection', label: 'Privacy and data protection' },
];
export const RATINGS = ['SATISFACTORY', 'MINOR_CONCERNS', 'MAJOR_CONCERNS', 'NOT_APPLICABLE'];
export const RATING_LABELS = {
  SATISFACTORY: 'Satisfactory',
  MINOR_CONCERNS: 'Minor concerns',
  MAJOR_CONCERNS: 'Major concerns',
  NOT_APPLICABLE: 'Not applicable',
};
export const RECOMMENDATIONS = ['APPROVE', 'APPROVE_WITH_CONDITIONS', 'MINOR_REVISIONS', 'MAJOR_REVISIONS', 'REJECT'];
export const RECOMMENDATION_LABELS = {
  APPROVE: 'Approve',
  APPROVE_WITH_CONDITIONS: 'Approve with conditions',
  MINOR_REVISIONS: 'Minor revisions',
  MAJOR_REVISIONS: 'Major revisions',
  REJECT: 'Not approve',
};

export const DEFAULT_DUE_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;
const text = (v, max = 20000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/* ------------------------------------------------------------------ stages */

/** The stage waiting for a decision and its type: { index, stage, type } (type null when none). */
export function currentStage(version) {
  const index = currentStageIndex(version);
  const stage = index >= 0 ? version.stages[index] : null;
  return { index, stage, type: stage ? stageType(stage, String(version?.kind || '').startsWith('EXTERNAL') ? 'EXTERNAL' : null) : null };
}

/** Is there a BOARD stage after the current one? */
export function boardStageAhead(version) {
  const { index } = currentStage(version);
  if (index < 0) return false;
  return version.stages.slice(index + 1).some((s) => stageType(s) === 'BOARD');
}

/** Does this version's route have a REVIEW stage still ahead or current? */
export function routeHasPendingReview(version) {
  if (!Array.isArray(version?.stages)) return false;
  return version.stages.some((s) => stageType(s) === 'REVIEW' && (s.state === 'CURRENT' || s.state === 'PENDING'));
}

/* ------------------------------------------------------------- permissions */

const isOffice = (user) => OFFICE_ACCOUNT_TYPES.includes(user?.accountType);

/**
 * Assign, reassign and withdraw reviewers: the research office or the Head of Ethics of
 * the applicant's institution, never on their own protocol.
 * facts: { sharesTenant, isApplicant }
 */
export function canManageEthicsReviewers(user, { sharesTenant = false, isApplicant = false } = {}) {
  if (!user || isApplicant) return false;
  if (user.accountType === 'GLOBAL_ADMIN') return true;
  return (isOffice(user) || user.accountType === 'ETHICS_CHAIR') && sharesTenant;
}

/**
 * Record the Ethics Board's verdict: the Head of Ethics of the applicant's institution;
 * the research office only when the institution has no active Head of Ethics.
 * facts: { sharesTenant, isApplicant, institutionHasChair }
 */
export function canRecordBoardVerdict(user, { sharesTenant = false, isApplicant = false, institutionHasChair = false } = {}) {
  if (!user || isApplicant) return false;
  if (user.accountType === 'ETHICS_CHAIR') return sharesTenant;
  if (institutionHasChair) return false;
  if (user.accountType === 'GLOBAL_ADMIN') return true;
  return isOffice(user) && sharesTenant;
}

/**
 * May this user record this decision on the current stage? Returns { ok, status, reason }.
 * decision: APPROVED | CONDITIONAL_APPROVAL | REVISION_REQUESTED | REJECTED
 * facts: { sharesTenant, isApplicant, institutionHasChair, assignments, boardAhead }
 *
 *  SCREENING, VERIFICATION  the research office. When an Ethics Board stage lies ahead it can
 *                           pass the version on or return it, but the verdict (conditional
 *                           approval, not approved) is the board's.
 *  REVIEW                   passes on its own when every active assignment is submitted. The
 *                           research office or Head of Ethics may move it on once that is true,
 *                           or return the version to the researcher; nobody can approve it past
 *                           outstanding reviews, and the verdict belongs to the board.
 *  BOARD                    the Head of Ethics (office fallback without one).
 */
export function stageDecisionCheck(user, type, decision, facts = {}) {
  const { sharesTenant = false, isApplicant = false, assignments = [] } = facts;
  const office = !isApplicant && (user?.accountType === 'GLOBAL_ADMIN' || (isOffice(user) && sharesTenant));
  const deny = (reason, status = 403) => ({ ok: false, status, reason });

  if (type === 'BOARD') {
    if (!canRecordBoardVerdict(user, facts)) {
      return deny(facts.institutionHasChair
        ? 'Only the Head of Ethics records the Ethics Board\'s verdict.'
        : 'Only the Head of Ethics, or the research office when there is none, records the Ethics Board\'s verdict.');
    }
    return { ok: true };
  }
  if (type === 'REVIEW') {
    if (!canManageEthicsReviewers(user, { sharesTenant, isApplicant })) return deny('Only the research office or the Head of Ethics can act on the reviewer stage.');
    if (decision === 'REVISION_REQUESTED') return { ok: true };
    if (decision !== 'APPROVED') return deny('The verdict belongs to the Ethics Board. At the reviewer stage you can only return the version to the researcher.', 400);
    const progress = reviewProgress(assignments);
    if (!progress.complete) {
      return deny(progress.active
        ? `Waiting on ${progress.outstanding} of ${progress.active} assigned review${progress.active === 1 ? '' : 's'}. The stage passes when every assigned reviewer has submitted.`
        : 'Assign at least one reviewer. The stage passes when every assigned reviewer has submitted.', 409);
    }
    return { ok: true };
  }
  // SCREENING and VERIFICATION (and any stage without a type).
  if (!office) return deny('Only the research office of the applicant\'s institution can act on this stage, and not on its own application.');
  if (facts.boardAhead && (decision === 'CONDITIONAL_APPROVAL' || decision === 'REJECTED')) {
    return deny('The verdict belongs to the Ethics Board. At this stage you can pass the version on or return it to the researcher.', 400);
  }
  return { ok: true };
}

/* ------------------------------------------------------------- assignments */

export const isActiveAssignment = (a) => ACTIVE_ASSIGNMENT_STATUSES.includes(a?.status);

/** Where the assigned reviews of one version stand. */
export function reviewProgress(assignments = []) {
  const active = assignments.filter(isActiveAssignment);
  const submitted = active.filter((a) => a.status === 'SUBMITTED').length;
  return {
    active: active.length,
    submitted,
    outstanding: active.length - submitted,
    pendingResponse: active.filter((a) => a.status === 'PENDING').length,
    declined: assignments.filter((a) => a.status === 'DECLINED').length,
    complete: active.length > 0 && submitted === active.length,
  };
}

/** A REVIEW stage passes when at least one reviewer is assigned and every active assignment is submitted. */
export const reviewStageComplete = (assignments = []) => reviewProgress(assignments).complete;

/**
 * Can this account be assigned to review this protocol? Returns { ok, reason }.
 * reviewer: { id, accountType, status, deletedAt, tenantId }
 */
export function assignableReviewer(reviewer, { tenantId = null, applicantId = null, existing = [] } = {}) {
  if (!reviewer) return { ok: false, reason: 'Reviewer not found.' };
  if (!REVIEWER_ACCOUNT_TYPES.includes(reviewer.accountType)) return { ok: false, reason: 'Only Ethics Reviewers and the Head of Ethics can be assigned a review.' };
  if (reviewer.status !== 'ACTIVE' || reviewer.deletedAt) return { ok: false, reason: 'This reviewer\'s account is not active.' };
  if (!tenantId || reviewer.tenantId !== tenantId) return { ok: false, reason: 'Reviewers must belong to the applicant\'s institution.' };
  if (reviewer.id === applicantId) return { ok: false, reason: 'A researcher cannot review their own protocol.' };
  if (existing.some((a) => a.reviewerId === reviewer.id && isActiveAssignment(a))) return { ok: false, reason: 'This reviewer is already assigned to this version.' };
  return { ok: true, reason: null };
}

/** Due date from input (must be in the future), or DEFAULT_DUE_DAYS from now. Returns { ok, date, reason }. */
export function parseDueDate(value, now = new Date()) {
  if (value === undefined || value === null || value === '') return { ok: true, date: new Date(now.getTime() + DEFAULT_DUE_DAYS * DAY) };
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return { ok: false, reason: 'The due date is not a valid date.' };
  // A date-only value means the end of that day.
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) d.setUTCHours(23, 59, 59, 0);
  if (d <= now) return { ok: false, reason: 'The due date must be in the future.' };
  return { ok: true, date: d };
}

/** Assignment actions and the statuses they may start from. */
export const ASSIGNMENT_TRANSITIONS = {
  accept: { from: ['PENDING'], to: 'ACCEPTED', by: 'reviewer' },
  decline: { from: ['PENDING', 'ACCEPTED'], to: 'DECLINED', by: 'reviewer' },
  save: { from: ['ACCEPTED'], to: 'ACCEPTED', by: 'reviewer' },
  submit: { from: ['ACCEPTED'], to: 'SUBMITTED', by: 'reviewer' },
  withdraw: { from: ['PENDING', 'ACCEPTED'], to: 'WITHDRAWN', by: 'manager' },
  reassign: { from: ['PENDING', 'ACCEPTED', 'DECLINED'], to: 'WITHDRAWN', by: 'manager' },
  extend: { from: ['PENDING', 'ACCEPTED'], to: null, by: 'manager' },
};

export function transitionCheck(action, assignment) {
  const t = ASSIGNMENT_TRANSITIONS[action];
  if (!t) return { ok: false, reason: `Unknown action. Use one of ${Object.keys(ASSIGNMENT_TRANSITIONS).join(', ')}.` };
  if (!t.from.includes(assignment?.status)) {
    return { ok: false, reason: `This review is ${String(ASSIGNMENT_STATUS_LABELS[assignment?.status] || assignment?.status).toLowerCase()}, so you cannot ${action} it now.` };
  }
  return { ok: true, reason: null, ...t };
}

/** The review fields a reviewer may send, cleaned. Unknown sections and ratings are dropped. */
export function cleanReviewInput(body = {}) {
  const ratingsIn = body.ratings && typeof body.ratings === 'object' ? body.ratings : {};
  const commentsIn = body.sectionComments && typeof body.sectionComments === 'object' ? body.sectionComments : {};
  const ratings = {};
  const sectionComments = {};
  for (const s of REVIEW_SECTIONS) {
    if (RATINGS.includes(ratingsIn[s.key])) ratings[s.key] = ratingsIn[s.key];
    const c = text(commentsIn[s.key], 5000);
    if (c) sectionComments[s.key] = c;
  }
  return {
    ratings,
    sectionComments,
    recommendation: RECOMMENDATIONS.includes(body.recommendation) ? body.recommendation : null,
    commentsToResearcher: text(body.commentsToResearcher) || null,
    confidentialComments: text(body.confidentialComments) || null,
  };
}

/** Is a review ready to submit? Returns { ok, errors: [] }. */
export function validateReviewSubmission(review = {}) {
  const errors = [];
  if (review.conflictOfInterest !== false) errors.push('Declare that you have no conflict of interest before submitting.');
  const missing = REVIEW_SECTIONS.filter((s) => !RATINGS.includes(review.ratings?.[s.key]));
  if (missing.length) errors.push(`Rate every section: ${missing.map((s) => s.label).join(', ')}.`);
  if (!RECOMMENDATIONS.includes(review.recommendation)) errors.push('Choose a recommendation.');
  if (review.recommendation && review.recommendation !== 'APPROVE' && !String(review.commentsToResearcher || '').trim()) {
    errors.push('Add comments to the researcher explaining what should change.');
  }
  return { ok: errors.length === 0, errors };
}

/* --------------------------------------------------------------- visibility */

const fullName = (u) => (u ? `${u.givenName || ''} ${u.familyName || ''}`.trim() || u.email || null : null);

/** Everything about an assignment: the research office and Head of Ethics. */
export function staffAssignmentView(a) {
  return {
    id: a.id,
    versionId: a.versionId,
    status: a.status,
    statusLabel: ASSIGNMENT_STATUS_LABELS[a.status] || a.status,
    reviewer: a.reviewer ? { id: a.reviewer.id, name: fullName(a.reviewer), email: a.reviewer.email, accountType: a.reviewer.accountType } : { id: a.reviewerId },
    assignedBy: a.assignedBy ? { id: a.assignedBy.id, name: fullName(a.assignedBy) } : null,
    dueDate: a.dueDate || null,
    overdue: Boolean(a.dueDate && isActiveAssignment(a) && a.status !== 'SUBMITTED' && new Date(a.dueDate) < new Date()),
    respondedAt: a.respondedAt || null,
    declineReason: a.declineReason || null,
    conflictOfInterest: a.conflictOfInterest ?? null,
    conflictDetails: a.conflictDetails || null,
    ratings: a.ratings || {},
    sectionComments: a.sectionComments || {},
    recommendation: a.recommendation || null,
    recommendationLabel: a.recommendation ? RECOMMENDATION_LABELS[a.recommendation] || a.recommendation : null,
    commentsToResearcher: a.commentsToResearcher || null,
    confidentialComments: a.confidentialComments || null,
    draftSavedAt: a.draftSavedAt || null,
    submittedAt: a.submittedAt || null,
    withdrawnAt: a.withdrawnAt || null,
    withdrawReason: a.withdrawReason || null,
    createdAt: a.createdAt || null,
  };
}

/**
 * A reviewer's own assignment. Drafts stay private to the reviewer until submitted, and
 * other reviewers' work is never shown.
 */
export const reviewerAssignmentView = (a) => {
  const v = staffAssignmentView(a);
  delete v.assignedBy;
  return v;
};

/**
 * What a researcher sees: submitted comments to the researcher only, numbered
 * "Reviewer 1", "Reviewer 2" by submission order. No names, ratings, recommendations or
 * confidential comments.
 */
export function applicantReviewView(assignments = []) {
  return assignments
    .filter((a) => a.status === 'SUBMITTED' && String(a.commentsToResearcher || '').trim())
    .sort((x, y) => new Date(x.submittedAt || 0) - new Date(y.submittedAt || 0))
    .map((a, i) => ({ label: `Reviewer ${i + 1}`, versionId: a.versionId, comments: a.commentsToResearcher, submittedAt: a.submittedAt || null }));
}

/* ------------------------------------------------------------------- board */

/** Clean and check the board verdict fields. Returns { ok, errors, verdict }. */
export function validateBoardVerdict(body = {}, now = new Date()) {
  const errors = [];
  const letter = text(body.letter, 50000);
  if (!letter) errors.push('Add the consolidated letter to the researcher.');
  let meetingDate = null;
  if (body.meetingDate) {
    meetingDate = new Date(body.meetingDate);
    if (Number.isNaN(meetingDate.getTime())) { errors.push('The meeting date is not a valid date.'); meetingDate = null; }
    else if (meetingDate.getTime() > now.getTime() + DAY) errors.push('The meeting date cannot be in the future.');
  }
  const minutesReference = text(body.minutesReference, 200) || null;
  return { ok: errors.length === 0, errors, verdict: { letter, meetingDate, minutesReference } };
}
