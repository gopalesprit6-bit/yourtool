// Password reset (forgot / reset). Starts the real app on an
// ephemeral port with a temporary database — never the real .env or
// the real data/yourtool.db. Exits non-zero if any check fails.
//
//   node tests/test-auth-reset.mjs
//
// The reset token itself is emailed, and SMTP is not configured in
// tests, so the token rows are written straight to the database
// (hashed, as the server stores them) and the reset endpoint is
// exercised with the raw token.
import { mkdtemp, rm } from 'node:fs/promises';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/server.js';

// Keep the tests hermetic (see test-auth.mjs for why blank, not delete).
process.env.GEMINI_API_KEY = '';
process.env.GOOGLE_CLIENT_ID = '';
process.env.GOOGLE_CLIENT_SECRET = '';
process.env.RAZORPAY_KEY_ID = '';
process.env.RAZORPAY_KEY_SECRET = '';
process.env.SMTP_HOST = '';
process.env.SMTP_USER = '';
process.env.SMTP_PASS = '';

const failures = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`);
  if (!passed) failures.push(name);
}

const dir = await mkdtemp(path.join(os.tmpdir(), 'yourtool-reset-'));
const dbPath = path.join(dir, 'test.db');
const app = createApp({ dbPath, sessionSecret: 'reset-test-secret' });
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;
const db = app.locals.db;

function jar() {
  let cookie = '';
  return {
    async fetch(url, options = {}) {
      const res = await fetch(url, {
        ...options,
        headers: { ...(options.headers || {}), ...(cookie ? { Cookie: cookie } : {}) },
      });
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      return res;
    },
  };
}

async function post(client, url, body) {
  return client.fetch(`${base}${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function storeToken(userId, token, expiresInMs) {
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  db.prepare(
    'INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)',
  ).run(userId, hash, new Date(Date.now() + expiresInMs).toISOString());
}

const anon = jar();

// A user to reset.
let res = await post(anon, '/api/auth/signup', {
  name: 'Reset User',
  email: 'reset@example.com',
  password: 'oldpassword123',
  termsAccepted: true,
});
check('setup: signup ok', res.status, 201);
const userId = (await res.json()).user.id;

// A second browser signed in as the same user — the reset must sign
// it out too, in case the password was changed because the account
// was compromised.
const otherBrowser = jar();
res = await post(otherBrowser, '/api/auth/login', {
  email: 'reset@example.com',
  password: 'oldpassword123',
  termsAccepted: true,
});
check('setup: second browser signed in', res.status, 200);

// Forgot: the answer is the same whether the email exists or not —
// saying otherwise would let anyone check who has an account.
res = await post(anon, '/api/auth/forgot', { email: 'nobody@example.com' });
check('forgot: unknown email still 200', res.status, 200);
check(
  'forgot: unknown email creates no token',
  db.prepare('SELECT COUNT(*) AS n FROM password_resets').get().n,
  0,
);
res = await post(anon, '/api/auth/forgot', { email: 'reset@example.com' });
check('forgot: known email 200', res.status, 200);
check(
  'forgot: token row created even without SMTP',
  db.prepare('SELECT COUNT(*) AS n FROM password_resets').get().n,
  1,
);

// Reset: unknown token, expired token, short password — all refused,
// and a failed attempt does not burn the token.
const token = 'reset-token-for-test-only-0123456789abcdef';
storeToken(userId, token, 60 * 60 * 1000);
const expiredToken = 'expired-token-for-test-only-0123456789abcdef';
storeToken(userId, expiredToken, -60 * 1000);
res = await post(anon, '/api/auth/reset', { token: 'no-such-token', newPassword: 'newpassword123' });
check('reset: unknown token rejected', res.status, 400);
res = await post(anon, '/api/auth/reset', { token: expiredToken, newPassword: 'newpassword123' });
check('reset: expired token rejected', res.status, 400);
res = await post(anon, '/api/auth/reset', { token, newPassword: 'short' });
check('reset: short password rejected', res.status, 400);
res = await post(anon, '/api/auth/reset', { token, newPassword: 'elevenchars' });
check('reset: 11-char password rejected', res.status, 400);
res = await post(anon, '/api/auth/reset', { token, newPassword: 'a'.repeat(73) });
check('reset: 73-byte password rejected', res.status, 400);
res = await post(anon, '/api/auth/reset', { token, newPassword: 'newpassword123' });
check('reset: valid token works', res.status, 200);
res = await post(anon, '/api/auth/reset', { token, newPassword: 'anotherpassword123' });
check('reset: token cannot be reused', res.status, 400);

// The new password works; the old one does not — and the reset
// signed every session out, so the other browser is signed out too.
res = await otherBrowser.fetch(`${base}/api/auth/me`);
check('reset: other browser signed out', (await res.json()).signedIn, false);
res = await post(anon, '/api/auth/login', { email: 'reset@example.com', password: 'oldpassword123' });
check('reset: old password rejected', res.status, 401);
res = await post(anon, '/api/auth/login', { email: 'reset@example.com', password: 'newpassword123' });
check('reset: new password works', res.status, 200);
res = await anon.fetch(`${base}/api/auth/me`);
check('reset: signed in after reset login', (await res.json()).signedIn, true);

// Two tokens for the same user: resetting with the first must kill
// the second — a sibling link asked for earlier cannot reset the
// password after this one already did.
const tokenA = 'sibling-token-a-for-test-only-0123456789abcdef';
const tokenB = 'sibling-token-b-for-test-only-0123456789abcdef';
storeToken(userId, tokenA, 60 * 60 * 1000);
storeToken(userId, tokenB, 60 * 60 * 1000);
res = await post(anon, '/api/auth/reset', { token: tokenA, newPassword: 'sibling-new-password-123' });
check('reset: first sibling token works', res.status, 200);
res = await post(anon, '/api/auth/reset', { token: tokenB, newPassword: 'anotherpassword123' });
check('reset: second sibling token refused', res.status, 400);

// Forgot is rate limited: 5 an hour per IP. Two calls were already
// made above, so three more pass and the sixth is refused.
storeToken(userId, 'stale-prior-token-0123456789abcdef', 60 * 60 * 1000);
for (let i = 1; i <= 3; i += 1) {
  res = await post(anon, '/api/auth/forgot', { email: 'reset@example.com' });
  check(`forgot: rate limit use ${i + 2} allowed`, res.status, 200);
  if (i === 1) {
    // The new request retires the stale token stored above, so only
    // its own row remains for this user.
    check(
      'forgot: prior tokens deleted by new request',
      db.prepare('SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ?').get(userId).n,
      1,
    );
  }
}
res = await post(anon, '/api/auth/forgot', { email: 'reset@example.com' });
check('forgot: 6th in an hour refused', res.status, 429);

await new Promise((resolve) => server.close(resolve));
db.close();
await rm(dir, { recursive: true, force: true });

if (failures.length) {
  console.log(`\n${failures.length} auth-reset check(s) failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log('\nall auth-reset checks passed');
