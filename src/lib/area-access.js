/**
 * Who may open which signed-in area of the app (#245). Pure (no Prisma, no
 * aliases) so the proxy, the login page and node:test share one set of rules.
 *
 * Signed out → the login page, then back to the page asked for.
 * Signed in but the wrong role → the user's own dashboard.
 * Global admins may open every area (they switch interfaces).
 */
import { ETHICS_ACCOUNT_TYPES, dashboardRouteFor } from './account-types.js';

const OFFICE = ['RESEARCH_ADMIN', 'INSTITUTION_ADMIN'];

/**
 * Areas, most specific first. roles: null means any signed-in account.
 * open: paths inside the area that other signed-in accounts may also open, because
 * links to them are sent to those accounts.
 */
export const AREAS = [
  { prefix: '/global-admin', roles: ['GLOBAL_ADMIN'] },
  { prefix: '/institution-admin', roles: ['INSTITUTION_ADMIN'] },
  {
    prefix: '/institution',
    roles: OFFICE,
    open: [
      // Reviewer invitations link here; any invited account may review (proposalReviewContext checks).
      { pattern: /^\/institution\/proposals\/review\/[^/]+\/?$/, roles: null },
      // "Reviewer declined, assign another" notices reach whoever assigned, incl. the Head of Ethics.
      { pattern: /^\/institution\/ethics\/review\//, roles: ETHICS_ACCOUNT_TYPES },
    ],
  },
  { prefix: '/foundation', roles: ['FOUNDATION_ADMIN'] },
  { prefix: '/reviewer', roles: ETHICS_ACCOUNT_TYPES },
  { prefix: '/researcher', roles: null },
  { prefix: '/dashboard', roles: null },
  { prefix: '/select-interface', roles: null },
  { prefix: '/logs', roles: null },
];

/** Prefixes the proxy runs on (keep in step with config.matcher in src/proxy.js). */
export const GATED_PREFIXES = AREAS.map((a) => a.prefix);

const inPrefix = (pathname, prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** The area a path belongs to, or null for public pages. */
export function areaFor(pathname = '/') {
  return AREAS.find((a) => inPrefix(pathname, a.prefix)) || null;
}

/** sessionStorage key that carries the redirect through the ORCID sign-in. */
export const POST_LOGIN_REDIRECT_KEY = 'hospitium_post_login_redirect';

/** Same rule as the login page: a same-site path only, never another host. */
export function isSafeRedirect(target) {
  return typeof target === 'string'
    && target.startsWith('/')
    && !target.startsWith('//')
    && !target.startsWith('/\\')
    && !target.includes('://')
    && !/[\r\n]/.test(target);
}

/** /login?redirect=<path and query> */
export function loginUrlFor(pathname, search = '') {
  const target = `${pathname}${search || ''}`;
  return isSafeRedirect(target) ? `/login?redirect=${encodeURIComponent(target)}` : '/login';
}

/**
 * @param pathname  the requested path
 * @param user      { accountType } or null when there is no valid session
 * @returns { action: 'allow' } | { action: 'login' } | { action: 'home', to }
 */
export function accessDecision(pathname, user) {
  const area = areaFor(pathname);
  if (!area) return { action: 'allow' };
  if (!user) return { action: 'login' };
  const type = user.accountType;
  if (type === 'GLOBAL_ADMIN' || area.roles === null || area.roles.includes(type)) return { action: 'allow' };
  const exception = (area.open || []).find((o) => o.pattern.test(pathname));
  if (exception && (exception.roles === null || exception.roles.includes(type))) return { action: 'allow' };
  const home = dashboardRouteFor(type);
  // Never bounce someone to a page they cannot open either.
  return areaFor(home) === area ? { action: 'allow' } : { action: 'home', to: home };
}
