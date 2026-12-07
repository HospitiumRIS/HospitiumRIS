/**
 * Does this API response mean the session ended (#245)? Pure, for node:test.
 * Only the app's own API (same origin, /api/...) counts, and not the sign-in routes
 * themselves (a failed login or /api/auth/me check is not "your session ended").
 */
export function isSessionExpiryResponse(url, status, origin = '') {
  if (status !== 401 || !url) return false;
  let path = String(url);
  if (origin && path.startsWith(origin)) path = path.slice(origin.length);
  if (/^https?:\/\//i.test(path) || path.startsWith('//')) return false; // another site
  if (!path.startsWith('/api/')) return false;
  return !path.startsWith('/api/auth/');
}
