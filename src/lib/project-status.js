/**
 * Status of a running project (an APPROVED proposal). Pure: no database.
 *
 * Project status is separate from the proposal's review status: the review decides
 * DRAFT / UNDER_REVIEW / APPROVED / REJECTED, and only the review pages change it.
 * Once approved, the project team or the research office mark the project Active,
 * On Hold or Completed.
 */

export const PROJECT_STATUSES = ['Active', 'On Hold', 'Completed'];
const OFFICE = ['RESEARCH_ADMIN', 'INSTITUTION_ADMIN', 'GLOBAL_ADMIN'];

/** The status a project page shows: review status until approved, then the project status. */
export function projectStatusOf(proposal = {}) {
  if (proposal.status === 'APPROVED') return PROJECT_STATUSES.includes(proposal.projectStatus) ? proposal.projectStatus : 'Active';
  if (proposal.status === 'SUBMITTED' || proposal.status === 'UNDER_REVIEW') return 'Review';
  if (proposal.status === 'REJECTED') return 'Not approved';
  return 'Planning';
}

/**
 * May this user set this project's status? Returns { ok } or { status, error }.
 * inScope: the user can see the proposal; involved: creator, PI, co-investigator or follow-up.
 */
export function checkProjectStatusChange(user, proposal, newStatus, { inScope = false, involved = false } = {}) {
  if (!inScope) return { status: 404, error: 'Proposal not found' };
  const office = Boolean(user && OFFICE.includes(user.accountType));
  if (!office && !involved) return { status: 403, error: 'Only the project team or the research office can change the project status' };
  if (proposal?.status !== 'APPROVED') return { status: 409, error: 'Only approved projects have a project status. The review decides the proposal status.' };
  if (!PROJECT_STATUSES.includes(newStatus)) return { status: 400, error: `Choose ${PROJECT_STATUSES.join(', ')}` };
  return { ok: true };
}
