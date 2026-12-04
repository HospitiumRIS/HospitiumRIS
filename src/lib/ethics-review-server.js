/**
 * Database side of ethics review by assigned reviewers and the Ethics Board (#218).
 * Rules live in ethics-review.js.
 */
import { resolveEthicsApplicationTenantId, resolveTenantId } from './tenant.js';
import { decideVersion, ensureVersions, getWorkflowForApplication } from './ethics-versions-server.js';
import { openVersion, versionLabel } from './ethics-versions.js';
import { currentStage, reviewProgress } from './ethics-review.js';

export const REVIEWER_SELECT = { id: true, givenName: true, familyName: true, email: true, accountType: true };

export const ASSIGNMENT_INCLUDE = {
  reviewer: { select: REVIEWER_SELECT },
  assignedBy: { select: REVIEWER_SELECT },
};

/** Active Heads of Ethics of an institution. */
export async function institutionChairs(prisma, tenantId) {
  if (!tenantId) return [];
  return prisma.user.findMany({
    where: {
      accountType: 'ETHICS_CHAIR',
      status: 'ACTIVE',
      deletedAt: null,
      OR: [{ secondaryInstitutionId: tenantId }, { institution: { is: { id: tenantId } } }],
    },
    select: REVIEWER_SELECT,
  });
}

/**
 * Who the signed-in user is in relation to this protocol: same institution, the applicant,
 * whether the institution has a Head of Ethics.
 */
export async function ethicsReviewFacts(prisma, user, application) {
  const tenantId = await resolveEthicsApplicationTenantId(prisma, application);
  const userTenant = resolveTenantId(user);
  const sharesTenant = user?.accountType === 'GLOBAL_ADMIN' || Boolean(tenantId && userTenant === tenantId);
  const chairs = await institutionChairs(prisma, tenantId);
  return {
    tenantId,
    sharesTenant,
    isApplicant: application?.userId === user?.id,
    institutionHasChair: chairs.length > 0,
    chairs,
  };
}

export async function loadAssignments(prisma, where) {
  return prisma.ethicsReviewAssignment.findMany({ where, include: ASSIGNMENT_INCLUDE, orderBy: { createdAt: 'asc' } });
}

async function notify(prisma, data) {
  try {
    await prisma.notification.create({ data: { category: 'ETHICS', ...data } });
  } catch (error) {
    console.warn('Could not create ethics notification', error?.message);
  }
}

export async function notifyReviewerAssigned(prisma, { app, version, assignment }) {
  const due = assignment.dueDate ? ` by ${new Date(assignment.dueDate).toISOString().slice(0, 10)}` : '';
  await notify(prisma, {
    userId: assignment.reviewerId,
    ethicsApplicationId: app.id,
    type: 'ETHICS_REVIEW_ASSIGNED',
    title: 'Ethics review assigned',
    message: `You have been asked to review ${versionLabel(version)} of "${app.title}"${due}. Accept or decline, and declare any conflict of interest.`,
    actionRequired: true,
    actionUrl: '/reviewer',
    actionLabel: 'Open review',
    data: { assignmentId: assignment.id, versionId: version.id, dueDate: assignment.dueDate || null },
  });
}

/** Every assigned review is in: tell the Head of Ethics (or, with none, whoever assigned). */
async function notifyReviewsComplete(prisma, { app, version, assignments, facts }) {
  const recipients = facts.chairs.length
    ? facts.chairs.map((c) => c.id)
    : [...new Set(assignments.map((a) => a.assignedById).filter(Boolean))];
  const n = assignments.filter((a) => a.status === 'SUBMITTED').length;
  for (const userId of recipients) {
    await notify(prisma, {
      userId,
      ethicsApplicationId: app.id,
      type: 'ETHICS_REVIEWED',
      title: 'Reviews complete',
      message: `All ${n} assigned review${n === 1 ? ' is' : 's are'} in for ${versionLabel(version)} of "${app.title}". It is ready for the Ethics Board's verdict.`,
      actionRequired: true,
      actionUrl: facts.chairs.length ? '/reviewer' : `/institution/ethics/review/${app.id}/review`,
      actionLabel: 'Record verdict',
      data: { versionId: version.id },
    });
  }
}

/**
 * If the open version is at a REVIEW stage and every active assignment is submitted,
 * pass the stage (and keep going if the next stage is also a complete REVIEW stage).
 * Called after a review is submitted, an assignment is withdrawn or declined, and a
 * stage is approved. Returns the decideVersion result of the last advance, or null.
 */
export async function advanceReviewStageIfComplete(prisma, app, { workflow = null } = {}) {
  const wf = workflow || (await getWorkflowForApplication(prisma, app));
  let result = null;
  for (let guard = 0; guard < 8; guard += 1) {
    const versions = await ensureVersions(prisma, app, wf);
    const version = openVersion(versions);
    if (!version || currentStage(version).type !== 'REVIEW') break;
    const assignments = await loadAssignments(prisma, { versionId: version.id });
    const progress = reviewProgress(assignments);
    if (!progress.complete) break;
    result = await decideVersion(prisma, {
      app,
      version,
      versions,
      action: 'APPROVE',
      workflow: wf,
      by: { id: null, name: 'Assigned reviewers' },
      comment: `${progress.submitted} of ${progress.active} assigned review${progress.active === 1 ? '' : 's'} submitted.`,
    });
    const facts = await ethicsReviewFacts(prisma, { accountType: null }, app);
    await notifyReviewsComplete(prisma, { app, version: result.version, assignments, facts });
    app = result.application || app;
    if (result.outcome !== 'ADVANCED') break;
  }
  return result;
}
