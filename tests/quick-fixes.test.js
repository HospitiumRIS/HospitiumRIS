import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

test('#154: no API route reads params without await', () => {
  const offenders = walk('src/app/api')
    .filter((f) => f.endsWith('route.js'))
    .filter((f) => /^\s*(const|let) \{[^}]*\} = params;/m.test(readFileSync(f, 'utf8')));
  assert.deepEqual(offenders, []);
});

test('#33: the test page and backup files are gone', () => {
  assert.ok(!existsSync('src/app/researcher/test-notifications'));
  const strays = walk('src').filter((f) => /\.backup$|_backup\.js$|\.bak$|\.orig$/.test(f));
  assert.deepEqual(strays, []);
});

test('#31 / #45: security headers on, powered-by header off', async () => {
  const { default: config } = await import('../next.config.mjs');
  assert.equal(config.poweredByHeader, false);
  const [rule] = await config.headers();
  assert.equal(rule.source, '/:path*');
  const keys = rule.headers.map((h) => h.key);
  for (const k of ['X-Content-Type-Options', 'Referrer-Policy', 'Content-Security-Policy', 'Permissions-Policy']) assert.ok(keys.includes(k), k);
  assert.match(rule.headers.find((h) => h.key === 'Content-Security-Policy').value, /frame-ancestors 'self'/);
});

test('#32: API docs are hidden in production unless a global admin or ENABLE_API_DOCS', () => {
  const page = readFileSync('src/app/api-doc/page.jsx', 'utf8');
  assert.match(page, /process\.env\.NODE_ENV === "production" && process\.env\.ENABLE_API_DOCS !== "true"/);
  assert.match(page, /accountType !== "GLOBAL_ADMIN"\) notFound\(\)/);
});
