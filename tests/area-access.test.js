import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AREAS, accessDecision, areaFor, isSafeRedirect, loginUrlFor } from '../src/lib/area-access.js';
import { isSessionExpiryResponse } from '../src/lib/session-expiry.js';

const as = (accountType) => ({ accountType });

describe('page gate (#245)', () => {
  it('signed out: every signed-in area goes to login', () => {
    const pages = [
      '/researcher/projects/proposals/create?id=x',
      '/researcher',
      '/institution/proposals/review/abc',
      '/institution-admin/users',
      '/foundation/grants',
      '/global-admin',
      '/reviewer/ethics/1',
      '/dashboard',
      '/select-interface',
    ];
    for (const p of pages) {
      const path = p.split('?')[0];
      assert.equal(accessDecision(path, null).action, 'login', p);
    }
  });

  it('public pages stay public', () => {
    for (const p of ['/', '/login', '/register', '/about', '/activate', '/verify', '/auth/orcid/callback', '/resend-activation', '/api/proposals']) {
      assert.equal(accessDecision(p, null).action, 'allow', p);
    }
  });

  it('login link brings the user back to the same page and query', () => {
    assert.equal(
      loginUrlFor('/researcher/projects/proposals/create', '?id=cmwj1'),
      '/login?redirect=%2Fresearcher%2Fprojects%2Fproposals%2Fcreate%3Fid%3Dcmwj1',
    );
  });

  it('redirects can never leave the site', () => {
    for (const bad of ['//evil.com', 'https://evil.com', '/\\evil.com', 'evil.com', '/x\r\nSet-Cookie: a=b', '']) {
      assert.equal(isSafeRedirect(bad), false, JSON.stringify(bad));
    }
    assert.equal(isSafeRedirect('/researcher?x=1'), true);
    assert.equal(loginUrlFor('//evil.com', ''), '/login');
  });

  it('wrong role goes to its own dashboard', () => {
    assert.deepEqual(accessDecision('/institution/projects', as('RESEARCHER')), { action: 'home', to: '/researcher' });
    assert.deepEqual(accessDecision('/global-admin', as('RESEARCH_ADMIN')), { action: 'home', to: '/institution' });
    assert.deepEqual(accessDecision('/institution-admin', as('RESEARCH_ADMIN')), { action: 'home', to: '/institution' });
    assert.deepEqual(accessDecision('/foundation', as('RESEARCHER')), { action: 'home', to: '/researcher' });
    assert.deepEqual(accessDecision('/reviewer', as('RESEARCHER')), { action: 'home', to: '/researcher' });
  });

  it('right role, and global admins everywhere', () => {
    assert.equal(accessDecision('/institution/projects', as('RESEARCH_ADMIN')).action, 'allow');
    assert.equal(accessDecision('/institution-admin/users', as('INSTITUTION_ADMIN')).action, 'allow');
    assert.equal(accessDecision('/reviewer/ethics/1', as('ETHICS_CHAIR')).action, 'allow');
    assert.equal(accessDecision('/researcher/projects', as('RESEARCHER')).action, 'allow');
    for (const a of AREAS) assert.equal(accessDecision(a.prefix, as('GLOBAL_ADMIN')).action, 'allow', a.prefix);
  });

  it('links sent to other accounts still open', () => {
    // Reviewer invitations go to any invited account.
    assert.equal(accessDecision('/institution/proposals/review/abc', as('RESEARCHER')).action, 'allow');
    assert.equal(accessDecision('/institution/proposals/review', as('RESEARCHER')).action, 'home');
    // "Reviewer declined" notices go to whoever assigned, incl. the Head of Ethics.
    assert.equal(accessDecision('/institution/ethics/review/app1/review', as('ETHICS_CHAIR')).action, 'allow');
    assert.equal(accessDecision('/institution/ethics/review/app1/review', as('RESEARCHER')).action, 'home');
  });

  it('prefixes match whole path segments', () => {
    assert.equal(areaFor('/institution-admin/x').prefix, '/institution-admin');
    assert.equal(areaFor('/institutional-page'), null);
    assert.equal(areaFor('/researchers-network'), null);
  });

  it('session-ended detection only counts our own API, not sign-in routes', () => {
    assert.equal(isSessionExpiryResponse('/api/proposals/1', 401), true);
    assert.equal(isSessionExpiryResponse('https://hospitium.hospitiumris.org/api/proposals/1', 401, 'https://hospitium.hospitiumris.org'), true);
    assert.equal(isSessionExpiryResponse('/api/proposals/1', 403), false);
    assert.equal(isSessionExpiryResponse('/api/auth/login', 401), false);
    assert.equal(isSessionExpiryResponse('/api/auth/me', 401), false);
    assert.equal(isSessionExpiryResponse('https://pub.orcid.org/v3.0/x', 401), false);
  });

  it('the proxy covers every area and uses the shared session check', () => {
    const src = readFileSync('src/proxy.js', 'utf8');
    for (const a of AREAS) assert.ok(src.includes(`'${a.prefix}/:path*'`), `matcher for ${a.prefix}`);
    assert.match(src, /userFromSessionToken\(token\)/);
    assert.match(src, /export async function proxy\(/);
  });
});
