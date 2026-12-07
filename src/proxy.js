import { NextResponse } from 'next/server';
import { userFromSessionToken } from '@/lib/auth-server';
import { SESSION_COOKIE_NAME } from '@/lib/sessions';
import { clearSessionCookie } from '@/lib/session-cookie';
import { accessDecision, loginUrlFor } from '@/lib/area-access';

/**
 * Page gate (#245). Signed-in areas (/researcher, /institution, /institution-admin,
 * /foundation, /global-admin, /reviewer, /dashboard, ...) are never rendered without a
 * valid session: signed-out visitors go to /login?redirect=<this page> and come back
 * after signing in; accounts in the wrong area go to their own dashboard.
 *
 * API routes are not gated here; they answer 401/403 themselves.
 */
export async function proxy(request) {
  const { pathname, search } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value || null;

  let user = null;
  if (token) {
    try {
      user = await userFromSessionToken(token);
    } catch (error) {
      // Do not lock everyone out if the session lookup fails; pages and APIs still check.
      console.error('proxy: session lookup failed', error);
      return NextResponse.next();
    }
  }

  const decision = accessDecision(pathname, user);
  if (decision.action === 'allow') return NextResponse.next();

  const url = request.nextUrl.clone();
  url.search = '';
  if (decision.action === 'login') {
    const target = new URL(loginUrlFor(pathname, search), request.nextUrl.origin);
    url.pathname = target.pathname;
    url.search = target.search;
  } else {
    url.pathname = decision.to;
  }
  const response = NextResponse.redirect(url);
  response.headers.set('Cache-Control', 'no-store');
  // A cookie that no longer maps to a session is cleared, so the login page starts clean.
  if (token && !user) clearSessionCookie(response);
  return response;
}

export const config = {
  matcher: [
    '/researcher/:path*',
    '/institution/:path*',
    '/institution-admin/:path*',
    '/foundation/:path*',
    '/global-admin/:path*',
    '/reviewer/:path*',
    '/dashboard/:path*',
    '/select-interface/:path*',
    '/logs/:path*',
  ],
};
