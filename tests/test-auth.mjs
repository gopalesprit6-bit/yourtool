// Auth, tiers and admin-users checks. Starts the real app on an
// ephemeral port with a temporary database — never the real .env or
// the real data/yourtool.db. Exits non-zero if any check fails.
//
//   node tests/test-auth.mjs
import { mkdtemp, rm } from 'node:fs/promises';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { createApp } from '../server/server.js';
import { activatePlan } from '../server/users.js';

// Keep the tests hermetic: blank these out instead of deleting them.
// createApp() calls loadEnv(), which re-reads .env and would put back
// any deleted key that now has a real value in the file (e.g. the
// Google keys once they are set). An empty string stays in process.env,
// so loadEnv skips it, and the routes treat '' as "not configured".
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

const dir = await mkdtemp(path.join(os.tmpdir(), 'yourtool-auth-'));
const dbPath = path.join(dir, 'test.db');
const app = createApp({ dbPath, sessionSecret: 'test-secret' });
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;
const db = app.locals.db;

// Tiny cookie jar: one jar per "browser" (anon, user, admin).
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
    get cookie() {
      return cookie;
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

// --- Signup validation ---
const anon = jar();
let res = await post(anon, '/api/auth/signup', { name: 'Asha', email: 'not-an-email', password: 'longenoughpassword', termsAccepted: true });
check('signup: bad email rejected', res.status, 400);
res = await post(anon, '/api/auth/signup', { name: 'Asha', email: 'asha@example.com', password: 'short' });
check('signup: short password rejected', res.status, 400);
res = await post(anon, '/api/auth/signup', { name: 'Asha', email: 'asha@example.com', password: 'elevenchars' });
check('signup: 11-char password rejected', res.status, 400);
res = await post(anon, '/api/auth/signup', { name: '', email: 'asha@example.com', password: 'longenoughpassword', termsAccepted: true });
check('signup: missing name rejected', res.status, 400);

// --- Signup works, session created ---
res = await post(anon, '/api/auth/signup', {
  name: 'Asha Verma',
  email: 'asha@example.com',
  password: 'longenoughpassword',
  termsAccepted: true,
});
check('signup: created', res.status, 201);
const created = await res.json();
check('signup: plan is free', created.user.plan, 'free');
check('signup: email kept', created.user.email, 'asha@example.com');

// The Terms/Privacy checkbox is required on the page, and the
// server enforces it too — an old or hand-rolled client cannot
// create an account without accepting the terms.
res = await post(jar(), '/api/auth/signup', {
  name: 'No Terms',
  email: 'noterms@example.com',
  password: 'longenoughpassword',
});
check('signup: without termsAccepted rejected', res.status, 400);
res = await anon.fetch(`${base}/api/auth/me`);
const me = await res.json();
check('me: signed in', me.signedIn, true);

// --- Duplicate email ---
// Deliberately the same answer as a fresh signup (201, no user) —
// saying "already exists" would let anyone check whether an email
// has an account here. The second browser is NOT signed in.
const anon2 = jar();
res = await post(anon2, '/api/auth/signup', { name: 'Asha 2', email: 'asha@example.com', password: 'longenoughpassword', termsAccepted: true });
check('signup: duplicate email answered like a signup', res.status, 201);
const dup = await res.json();
check('signup: duplicate gives no user', dup.user, undefined);
res = await anon2.fetch(`${base}/api/auth/me`);
check('signup: duplicate does not sign in', (await res.json()).signedIn, false);

// --- Login ---
res = await post(anon2, '/api/auth/login', { email: 'asha@example.com', password: 'wrongpassword' });
check('login: wrong password rejected', res.status, 401);
res = await post(anon2, '/api/auth/login', { email: 'asha@example.com', password: 'longenoughpassword', termsAccepted: true });
check('login: correct password works', res.status, 200);
res = await anon2.fetch(`${base}/api/auth/me`);
check('me: login session works', (await res.json()).signedIn, true);

// --- Logout ---
res = await anon2.fetch(`${base}/api/auth/logout`, { method: 'POST' });
check('logout: ok', res.status, 200);
res = await anon2.fetch(`${base}/api/auth/me`);
check('me: signed out after logout', (await res.json()).signedIn, false);

// --- Google sign-in without configuration ---
res = await anon.fetch(`${base}/api/auth/google`);
check('google: 503 when not configured', res.status, 503);

// --- Tier limits: shrink the limits so the test runs fast ---
// Premium mode must be switched on for the premium limit to apply:
// the admin panel labels the toggle "Premium mode (higher daily
// limit)" and it is off by default (test-admin.mjs asserts that),
// so with it off a Premium user falls back to the free allowance
// (tiers.js) and the premium section below would see limit 2, not 3.
db.prepare("UPDATE settings SET value = '1' WHERE key = 'premium_enabled'").run();
db.prepare("UPDATE settings SET value = '2' WHERE key = 'anon_daily_limit'").run();
db.prepare("UPDATE settings SET value = '2' WHERE key = 'free_daily_limit'").run();
db.prepare("UPDATE settings SET value = '3' WHERE key = 'premium_daily_limit'").run();

// Anonymous: 2 uses of merge, then the 3rd is refused with a signup hint.
const anon3 = jar();
for (let i = 1; i <= 2; i += 1) {
  res = await post(anon3, '/api/use/merge', {});
  check(`anon limit: use ${i} allowed`, res.status, 200);
}
res = await post(anon3, '/api/use/merge', {});
check('anon limit: 3rd use refused', res.status, 429);
check('anon limit: upgrade hint is signup', (await res.json()).upgrade, 'signup');

// Signed-up free: 2 uses, then refused with a premium hint.
const freeUser = jar();
await post(freeUser, '/api/auth/signup', { name: 'Free User', email: 'free@example.com', password: 'longenoughpassword', termsAccepted: true });
for (let i = 1; i <= 2; i += 1) {
  res = await post(freeUser, '/api/use/merge', {});
  check(`free limit: use ${i} allowed`, res.status, 200);
}
res = await post(freeUser, '/api/use/merge', {});
check('free limit: 3rd use refused', res.status, 429);
check('free limit: upgrade hint is premium', (await res.json()).upgrade, 'premium');

// Premium: 3 uses (the premium limit set above), then refused.
const premiumUser = jar();
const signupRes = await post(premiumUser, '/api/auth/signup', { name: 'Prem User', email: 'prem@example.com', password: 'longenoughpassword', termsAccepted: true });
const premId = (await signupRes.json()).user.id;
activatePlan(db, premId, 'monthly');
for (let i = 1; i <= 3; i += 1) {
  res = await post(premiumUser, '/api/use/merge', {});
  check(`premium limit: use ${i} allowed`, res.status, 200);
}
res = await post(premiumUser, '/api/use/merge', {});
check('premium limit: 4th use refused', res.status, 429);

// Expiry: a Premium plan in the past behaves as free again.
db.prepare('UPDATE users SET plan_expires_at = ? WHERE id = ?').run(
  new Date(Date.now() - 1000).toISOString(),
  premId,
);
for (let i = 1; i <= 2; i += 1) {
  res = await post(premiumUser, '/api/use/split', {});
  check(`expired premium: use ${i} allowed (free limit)`, res.status, 200);
}
res = await post(premiumUser, '/api/use/split', {});
check('expired premium: 3rd use refused', res.status, 429);
res = await premiumUser.fetch(`${base}/api/auth/me`);
check('expired premium: plan reads as free', (await res.json()).user.plan, 'free');

// Unknown tool is rejected, not counted.
res = await post(anon3, '/api/use/not-a-tool', {});
check('use: unknown tool rejected', res.status, 400);

// --- Admin users section ---
// Seed the admin directly (the same row scripts/setup-admin.js makes).
db.prepare('INSERT INTO admin (username, password_hash) VALUES (?, ?)').run(
  'admin',
  bcrypt.hashSync('admin-password-123', 10),
);
const admin = jar();
res = await post(admin, '/api/admin/login', { username: 'admin', password: 'admin-password-123' });
check('admin login: ok', res.status, 200);

res = await anon3.fetch(`${base}/api/admin/users`);
check('admin users: anon gets 401', res.status, 401);
res = await freeUser.fetch(`${base}/api/admin/users`);
check('admin users: user session gets 401', res.status, 401);
res = await admin.fetch(`${base}/api/admin/users`);
check('admin users: admin gets 200', res.status, 200);
const usersBody = await res.json();
check('admin users: three users listed', usersBody.users.length, 3);
const asha = usersBody.users.find((u) => u.email === 'asha@example.com');
check('admin users: email visible to admin', asha.email, 'asha@example.com');
check('admin users: method is Email', asha.method, 'Email');
check('admin users: plan is free', asha.plan, 'free');

// Search filters the list.
res = await admin.fetch(`${base}/api/admin/users?search=prem@`);
check('admin users: search finds one', (await res.json()).users.length, 1);

// CSV export: headers, all three users.
res = await admin.fetch(`${base}/api/admin/users/export`);
check('csv: 200', res.status, 200);
check('csv: content type', (res.headers.get('content-type') || '').includes('text/csv'), true);
const csv = await res.text();
check('csv: header row', csv.split('\n')[0], 'name,email,signup_method,plan,plan_expires_at,signup_date');
check('csv: contains asha email', csv.includes('asha@example.com'), true);
check('csv: three data rows', csv.trim().split('\n').length, 4);
res = await anon3.fetch(`${base}/api/admin/users/export`);
check('csv: anon gets 401', res.status, 401);

// Admin plan change + password reset.
const freeId = usersBody.users.find((u) => u.email === 'free@example.com').id;
res = await post(admin, `/api/admin/users/${freeId}/plan`, { plan: 'premium', days: 30 });
check('admin plan: set premium', res.status, 200);
check('admin plan: plan is premium', (await res.json()).user.plan, 'premium');
res = await post(admin, `/api/admin/users/${freeId}/plan`, { plan: 'premium', days: 0 });
check('admin plan: bad days rejected', res.status, 400);
res = await post(admin, `/api/admin/users/${freeId}/reset-password`, { newPassword: 'short' });
check('admin reset: short password rejected', res.status, 400);
res = await post(admin, `/api/admin/users/${freeId}/reset-password`, { newPassword: 'brand-new-password-123' });
check('admin reset: ok', res.status, 200);
res = await post(anon2, '/api/auth/login', { email: 'free@example.com', password: 'brand-new-password-123' });
check('admin reset: new password works', res.status, 200);

// Admin email: not configured, so it says so instead of failing quietly.
res = await post(admin, '/api/admin/email', { subject: 'Hello', message: 'Test' });
check('admin email: 503 when SMTP not set up', res.status, 503);
check('admin email: points at CSV', (await res.json()).error.includes('CSV'), true);
res = await post(admin, '/api/admin/email', { subject: '', message: 'Test' });
check('admin email: empty subject rejected', res.status, 400);

// Admin settings: the three limits round-trip.
res = await post(admin, '/api/admin/settings', { anonDailyLimit: 6, freeDailyLimit: 16, premiumDailyLimit: 101 });
check('admin settings: three limits saved', res.status, 200);
res = await admin.fetch(`${base}/api/admin/settings`);
const settings = await res.json();
check('admin settings: anon limit read back', settings.ads.anonDailyLimit, 6);
check('admin settings: free limit read back', settings.ads.freeDailyLimit, 16);
check('admin settings: premium limit read back', settings.ads.premiumDailyLimit, 101);
check('admin settings: mail not configured', settings.mailConfigured, false);
check('admin settings: users counted', settings.usersCount, 3);

// --- Passwords longer than bcrypt's 72 bytes are rejected ---
// bcrypt silently truncates past 72 bytes, so a 73-byte password
// would really be its first 72 bytes. 72 bytes exactly still works.
const longPass = jar();
res = await post(longPass, '/api/auth/signup', {
  name: 'Long Pass',
  email: 'long72@example.com',
  password: 'a'.repeat(73),
});
check('signup: 73-byte password rejected', res.status, 400);
res = await post(longPass, '/api/auth/signup', {
  name: 'Long Pass',
  email: 'long72@example.com',
  password: 'a'.repeat(72),
  termsAccepted: true,
});
check('signup: 72-byte password accepted', res.status, 201);

// --- A malformed session cookie is absent, not fatal ---
// %E0%A4%A is not valid UTF-8 after %-decoding; decodeURIComponent
// used to throw and kill the request. The user is simply signed out.
res = await fetch(`${base}/api/auth/me`, { headers: { Cookie: 'yourtool_session=%E0%A4%A' } });
check('me: malformed session cookie is 200', res.status, 200);
check('me: malformed session cookie not signed in', (await res.json()).signedIn, false);
res = await fetch(`${base}/api/auth/me`);
check('me: server alive after malformed cookie', res.status, 200);

// --- Admin per-tool toggles disable the browser tools server-side ---
// Disabling merge must refuse POST /api/use/merge with 403 before
// any daily-limit accounting; re-enabling must let it through again.
const toggleUser = jar();
res = await post(toggleUser, '/api/auth/signup', {
  name: 'Toggle User',
  email: 'toggle@example.com',
  password: 'longenoughpassword',
  termsAccepted: true,
});
check('tool toggle: user signup ok', res.status, 201);
res = await post(admin, '/api/admin/tools/merge', { enabled: false });
check('tool toggle: admin disables merge', res.status, 200);
res = await post(toggleUser, '/api/use/merge', {});
check('tool toggle: disabled merge is 403', res.status, 403);
res = await post(admin, '/api/admin/tools/merge', { enabled: true });
check('tool toggle: admin re-enables merge', res.status, 200);
res = await post(toggleUser, '/api/use/merge', {});
check('tool toggle: re-enabled merge works', res.status, 200);

// --- Google OAuth: PKCE + verified email ---
// The authorisation URL must carry a S256 code challenge, the token
// exchange must send the matching verifier, and an unverified Google
// email must not sign in. Google is mocked here (no test talks to it).
process.env.GOOGLE_CLIENT_ID = 'test-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
const realFetch = globalThis.fetch;
let tokenBody = null;
let userinfoProfile = {
  sub: 'google-123',
  email: 'oauth@example.com',
  email_verified: true,
  name: 'OAuth User',
};
globalThis.fetch = async (url, options = {}) => {
  const target = String(url);
  if (target === 'https://oauth2.googleapis.com/token') {
    tokenBody = new URLSearchParams(options.body);
    return { ok: true, json: async () => ({ access_token: 'tok', token_type: 'Bearer' }) };
  }
  if (target === 'https://openidconnect.googleapis.com/v1/userinfo') {
    return { ok: true, json: async () => userinfoProfile };
  }
  return realFetch(url, options);
};
function cookiesFromResponse(res) {
  return (res.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
}
function cookieValue(cookies, name) {
  return cookies
    .split('; ')
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}
async function startGoogle() {
  const res = await fetch(`${base}/api/auth/google`, { redirect: 'manual' });
  return { res, location: res.headers.get('location') || '', cookies: cookiesFromResponse(res) };
}
{
  const { res, location, cookies } = await startGoogle();
  check('oauth: start redirects', res.status, 302);
  check('oauth: redirect is accounts.google.com', location.includes('https://accounts.google.com/o/oauth2/v2/auth'), true);
  const params = new URL(location).searchParams;
  const challenge = params.get('code_challenge');
  check('oauth: PKCE challenge sent', Boolean(challenge), true);
  check('oauth: PKCE method is S256', params.get('code_challenge_method'), 'S256');
  const verifier = cookieValue(cookies, 'yourtool_oauth_verifier');
  check(
    'oauth: challenge is sha256 of verifier',
    challenge,
    crypto.createHash('sha256').update(verifier).digest('base64url'),
  );
  const state = cookieValue(cookies, 'yourtool_oauth_state');
  const cb = await fetch(`${base}/api/auth/google/callback?code=test-code&state=${state}`, {
    redirect: 'manual',
    headers: { Cookie: cookies },
  });
  check('oauth: callback redirects to account', cb.status, 302);
  check('oauth: callback location', cb.headers.get('location'), '/account.html?google=1');
  check('oauth: token exchange sent verifier', tokenBody?.get('code_verifier'), verifier);
  const sessionCookie = cookiesFromResponse(cb)
    .split('; ')
    .find((c) => c.startsWith('yourtool_session='));
  const meRes = await fetch(`${base}/api/auth/me`, { headers: { Cookie: sessionCookie } });
  const meBody = await meRes.json();
  check('oauth: signed in after google', meBody.signedIn, true);
  check('oauth: google email', meBody.user.email, 'oauth@example.com');
}
{
  // An unverified Google email is not proof of ownership — sign-in
  // must fail instead of creating an account for it.
  userinfoProfile = {
    sub: 'google-456',
    email: 'unverified@example.com',
    email_verified: false,
    name: 'Unverified',
  };
  const { cookies } = await startGoogle();
  const state = cookieValue(cookies, 'yourtool_oauth_state');
  const cb = await fetch(`${base}/api/auth/google/callback?code=test-code-2&state=${state}`, {
    redirect: 'manual',
    headers: { Cookie: cookies },
  });
  check('oauth: unverified email rejected', cb.status, 502);
  const meRes = await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookies } });
  check('oauth: unverified email not signed in', (await meRes.json()).signedIn, false);
}
globalThis.fetch = realFetch;
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;

await new Promise((resolve) => server.close(resolve));
db.close();
await rm(dir, { recursive: true, force: true });

console.log(`\nAuth: ${failures.length === 0 ? 'all checks passed' : `FAILURES: ${failures.join(', ')}`}`);
if (failures.length > 0) process.exit(1);
