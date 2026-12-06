/**
 * "What's next" on a proposal (#231): one line saying where it stands and who has it,
 * or what the researcher must do. Driven by the review pipeline, the latest version's
 * decision (#239) and grant tracking. No new statuses. Pure, for node:test.
 */
import { splitRequirements } from './proposal-versions.js';

const DAY = 24 * 60 * 60 * 1000;
const fmtDay = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Compact review summary (current stage, reviewers, waiting since, due date) from a
 * tracking row with pipeline.stages and stageProgress. Used by the list API and pages.
 */
export function summarizeReview(tracking) {
  if (!tracking) return null;
  const stages = [...(tracking.pipeline?.stages || [])].sort((a, b) => a.order - b.order);
  const stage = stages.find((item) => item.id === tracking.currentStageId)
    || stages.find((item) => item.order === tracking.currentStageOrder)
    || null;
  const progress = (tracking.stageProgress || []).find((item) => item.stageId === stage?.id) || null;
  const assigned = progress?.assignedReviewers || [];
  const completed = progress?.completedReviewers || [];
  const waitingSince = progress?.startedAt || progress?.createdAt || tracking.startedAt || tracking.createdAt || null;
  const days = stage?.daysToComplete;
  return {
    overallStatus: tracking.overallStatus,
    stageOrder: stage?.order || tracking.currentStageOrder || 1,
    stageCount: stages.length,
    stageName: stage?.name || null,
    stageStatus: progress?.status || 'NOT_STARTED',
    reviewersAssigned: assigned.length,
    reviewersCompleted: completed.filter((reviewer) => assigned.includes(reviewer)).length || completed.length,
    waitingSince,
    dueAt: waitingSince && Number.isFinite(days) && days > 0 ? new Date(new Date(waitingSince).getTime() + days * DAY).toISOString() : null,
  };
}

/**
 * @param proposal  { status, updatedAt, grantTrackingStatus, grantAppliedOn, projectStatus }
 * @param review    summarizeReview() output, or null
 * @param latestVersion { status, decision, decidedAt } or null
 * @param audience  'researcher' | 'institution'
 * @returns { text, tone, who, since, link }  link: 'comments' when the line should link to the requested changes
 */
export function proposalNextStep(proposal, { review = null, latestVersion = null, audience = 'researcher', now = new Date() } = {}) {
  const status = proposal?.status || 'DRAFT';
  const office = audience === 'institution';
  const decidedAt = latestVersion?.decidedAt || latestVersion?.decision?.at || null;

  if (status === 'DRAFT') {
    return { text: office ? 'Draft, not submitted yet' : 'Draft · submit it when it is ready', tone: 'neutral', who: 'researcher', since: null, link: null };
  }

  if (status === 'REVISION_REQUESTED') {
    const n = splitRequirements(latestVersion?.decision?.requirements || '').length;
    const changes = n ? plural(n, 'change') : 'changes';
    const since = decidedAt || proposal?.updatedAt || null;
    return office
      ? { text: `With the researcher${since ? ` since ${fmtDay(since)}` : ''} · ${changes} requested`, tone: 'warning', who: 'researcher', since, link: 'comments' }
      : { text: `Revisions requested: ${changes} · respond and resubmit`, tone: 'warning', who: 'researcher', since, link: 'comments' };
  }

  if (status === 'SUBMITTED' || status === 'UNDER_REVIEW') {
    const since = review?.waitingSince || proposal?.updatedAt || null;
    const assigned = review?.reviewersAssigned || 0;
    const done = review?.reviewersCompleted || 0;
    if (assigned > 0 && done < assigned) {
      const due = review?.dueAt;
      const overdue = due && new Date(due).getTime() < new Date(now).getTime();
      const when = due ? (overdue ? ` · overdue since ${fmtDay(due)}` : ` · due ${fmtDay(due)}`) : since ? ` since ${fmtDay(since)}` : '';
      return { text: `With ${plural(assigned, 'reviewer')}${done ? ` (${done} done)` : ''}${when}`, tone: overdue ? 'danger' : 'progress', who: 'reviewers', since, link: null };
    }
    if (assigned > 0 && done >= assigned) {
      return { text: office ? `Reviews in (${done} of ${assigned}) · record a decision` : `Reviews in · waiting for the research office's decision`, tone: 'progress', who: 'office', since, link: null };
    }
    const stage = review?.stageName ? ` (${review.stageName})` : '';
    return {
      text: office ? `Waiting for your review${stage}${since ? ` since ${fmtDay(since)}` : ''}` : `With the research office${since ? ` since ${fmtDay(since)}` : ''}`,
      tone: 'info', who: 'office', since, link: null,
    };
  }

  if (status === 'REJECTED') {
    return { text: `Not approved${decidedAt ? ` on ${fmtDay(decidedAt)}` : ''}`, tone: 'danger', who: null, since: decidedAt, link: null };
  }

  if (status === 'APPROVED') {
    const grant = proposal?.grantTrackingStatus || 'NOT_APPLIED';
    if (grant === 'AWARDED') {
      return { text: `Grant awarded · project ${String(proposal?.projectStatus || 'Active').toLowerCase()}`, tone: 'success', who: 'researcher', since: null, link: null };
    }
    if (grant === 'APPLIED') {
      return { text: `Approved · grant outcome pending${proposal?.grantAppliedOn ? ` since ${fmtDay(proposal.grantAppliedOn)}` : ''}`, tone: 'success', who: 'funder', since: proposal?.grantAppliedOn || null, link: null };
    }
    if (grant === 'REJECTED') return { text: 'Approved · grant not awarded', tone: 'success', who: null, since: null, link: null };
    if (grant === 'CANCELLED') return { text: 'Approved · grant application withdrawn', tone: 'success', who: null, since: null, link: null };
    return { text: 'Approved · next: record the grant outcome', tone: 'success', who: 'office', since: decidedAt, link: null };
  }

  return { text: '', tone: 'neutral', who: null, since: null, link: null };
}
