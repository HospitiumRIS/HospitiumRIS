import { staffSharesTenantWithEthicsApplication } from './tenant.js';
import { ACTIVE_ASSIGNMENT_STATUSES } from './ethics-review.js';

const STAFF_ACCOUNT_TYPES = ['RESEARCH_ADMIN', 'INSTITUTION_ADMIN', 'GLOBAL_ADMIN'];

/**
 * Whether an Ethics Reviewer has been assigned to review this protocol (#218): an
 * assignment on any of its versions that is awaiting a response, accepted or submitted.
 * Declined and withdrawn assignments give no access.
 */
export async function isAssignedEthicsReviewer(prisma, user, application) {
  if (!user?.id || !application?.id || !prisma?.ethicsReviewAssignment) return false;
  const count = await prisma.ethicsReviewAssignment.count({
    where: { ethicsApplicationId: application.id, reviewerId: user.id, status: { in: ACTIVE_ASSIGNMENT_STATUSES } },
  });
  return count > 0;
}

/**
 * Determine whether a user may read an ethics application (record, versions, files).
 *
 * - The applicant always can.
 * - Research office staff: protocols in their own institution (GLOBAL_ADMIN: all).
 * - Head of Ethics (ETHICS_CHAIR): protocols in their own institution.
 * - Ethics Reviewer (ETHICS_REVIEWER): only protocols assigned to them.
 */
export async function canAccessEthicsApplication(prisma, user, application) {
  if (!user || !application) return false;
  if (application.userId === user.id) return true;

  if (user.accountType === 'ETHICS_CHAIR') {
    return staffSharesTenantWithEthicsApplication(prisma, user, application);
  }
  if (user.accountType === 'ETHICS_REVIEWER') {
    if (!(await staffSharesTenantWithEthicsApplication(prisma, user, application))) return false;
    return isAssignedEthicsReviewer(prisma, user, application);
  }

  if (!STAFF_ACCOUNT_TYPES.includes(user.accountType)) return false;
  if (user.accountType === 'GLOBAL_ADMIN') return true;
  return staffSharesTenantWithEthicsApplication(prisma, user, application);
}

export async function canModifyEthicsApplication(prisma, user, application) {
  if (!user || !application) return false;
  if (application.userId === user.id) return true;
  return false;
}
