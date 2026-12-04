/**
 * Account types: labels, where each one lands after sign-in, and which ones an
 * institution admin manages. Pure module (no Prisma, no aliases) so it can be used
 * on the server, in client components and in node:test.
 */

export const ETHICS_REVIEWER = 'ETHICS_REVIEWER';
export const ETHICS_CHAIR = 'ETHICS_CHAIR';

/** Ethics committee accounts: they work in the /reviewer area. */
export const ETHICS_ACCOUNT_TYPES = [ETHICS_REVIEWER, ETHICS_CHAIR];

export const ACCOUNT_TYPE_LABELS = {
  RESEARCHER: 'Researcher',
  RESEARCH_ADMIN: 'Research Admin',
  ETHICS_REVIEWER: 'Ethics Reviewer',
  ETHICS_CHAIR: 'Head of Ethics',
  INSTITUTION_ADMIN: 'Institution Admin',
  FOUNDATION_ADMIN: 'Foundation Admin',
  OPERATIONS: 'Operations',
  GLOBAL_ADMIN: 'Global Admin',
};

/** Account types an institution admin can create, edit and switch between. */
export const INSTITUTION_MANAGEABLE_ACCOUNT_TYPES = [
  'RESEARCHER',
  'RESEARCH_ADMIN',
  ETHICS_REVIEWER,
  ETHICS_CHAIR,
];

/** Account types shown (and filterable) in Institution Admin → Users. */
export const INSTITUTION_LISTED_ACCOUNT_TYPES = [
  ...INSTITUTION_MANAGEABLE_ACCOUNT_TYPES,
  'INSTITUTION_ADMIN',
];

/** Account types whose name is a single "Name" field (an office, not a person). */
export const SINGLE_NAME_ACCOUNT_TYPES = ['RESEARCH_ADMIN'];

const DASHBOARD_ROUTES = {
  RESEARCHER: '/researcher',
  RESEARCH_ADMIN: '/institution',
  ETHICS_REVIEWER: '/reviewer',
  ETHICS_CHAIR: '/reviewer',
  FOUNDATION_ADMIN: '/foundation',
  INSTITUTION_ADMIN: '/institution-admin',
  GLOBAL_ADMIN: '/global-admin',
};

export function isEthicsAccountType(accountType) {
  return ETHICS_ACCOUNT_TYPES.includes(accountType);
}

export function accountTypeLabel(accountType) {
  if (!accountType) return '';
  return ACCOUNT_TYPE_LABELS[accountType] || String(accountType).replace(/_/g, ' ');
}

/** Where an account lands after signing in. */
export function dashboardRouteFor(accountType) {
  return DASHBOARD_ROUTES[accountType] || '/dashboard';
}
