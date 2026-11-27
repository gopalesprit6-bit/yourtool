// Auth, tiers and admin-users checks. Starts the real app on an
// ephemeral port with a temporary database — never the real .env or
// the real data/pdfkaro.db. Exits non-zero if any check fails.
//
//   node tests/test-auth.mjs
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { createApp } from '../server/server.js';
import { activatePlan } from '../server/users.js';
import { normalizePhone } from '../server/users.js';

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

const dir = await mkdtemp(path.join(os.tmpdir(), 'pdfkaro-auth-'));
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

// --- Phone normalisation (unit level) ---
check('phone: +91 98765 43210', normalizePhone('+91 98765 43210'), '919876543210');
check('phone: 9876543210', normalizePhone('9876543210'), '919876543210');
check('phone: 09876543210', normalizePhone('09876543210'), '919876543210');
check('phone: +1 415 555 0132', normalizePhone('+1 415 555 0132'), '14155550132');
check('phone: empty', normalizePhone(''), null);
check('phone: garbage', normalizePhone('abc'), null);
check('phone: too short', normalizePhone('12345'), null);

// --- Signup validation ---
const anon = jar();
let res = await post(anon, '/api/auth/signup', { name: 'Asha', email: 'not-an-email', password: 'longenoughpassword' });
check('signup: bad email rejected', res.status, 400);
res = await post(anon, '/api/auth/signup', { name: 'Asha', email: 'asha@example.com', password: 'short' });
check('signup: short password rejected', res.status, 400);
res = await post(anon, '/api/auth/signup', { name: 'Asha', email: 'asha@example.com', password: 'longenoughpassword', phone: 'abc' });
check('signup: bad phone rejected', res.status, 400);
res = await post(anon, '/api/auth/signup', { name: '', email: 'asha@example.com', password: 'longenoughpassword' });
check('signup: missing name rejected', res.status, 400);

// --- Signup works, phone stored, session created ---
res = await post(anon, '/api/auth/signup', {
  name: 'Asha Verma',
  email: 'asha@example.com',
  password: 'longenoughpassword',
  phone: '+91 98765 43210',
});
check('signup: created', res.status, 201);
const created = await res.json();
check('signup: plan is free', created.user.plan, 'free');
check('signup: email kept', created.user.email, 'asha@example.com');
check('signup: phone never in public user object', created.user.phone, undefined);
res = await anon.fetch(`${base}/api/auth/me`);
const me = await res.json();
check('me: signed in', me.signedIn, true);
check('me: phone stored normalised', me.phone, '919876543210');

// --- Duplicate email ---
const anon2 = jar();
res = await post(anon2, '/api/auth/signup', { name: 'Asha 2', email: 'asha@example.com', password: 'longenoughpassword' });
check('signup: duplicate email rejected', res.status, 409);

// --- Login ---
res = await post(anon2, '/api/auth/login', { email: 'asha@example.com', password: 'wrongpassword' });
check('login: wrong password rejected', res.status, 401);
res = await post(anon2, '/api/auth/login', { email: 'asha@example.com', password: 'longenoughpassword' });
check('login: correct password works', res.status, 200);
res = await anon2.fetch(`${base}/api/auth/me`);
check('me: login session works', (await res.json()).signedIn, true);

// --- Phone update from the account page ---
res = await post(anon2, '/api/auth/me/phone', { phone: '9988776655' });
check('phone update: ok', res.status, 200);
check('phone update: normalised', (await res.json()).phone, '919988776655');
res = await post(anon2, '/api/auth/me/phone', { phone: 'not-a-number' });
check('phone update: garbage rejected', res.status, 400);

// --- Logout ---
res = await anon2.fetch(`${base}/api/auth/logout`, { method: 'POST' });
check('logout: ok', res.status, 200);
res = await anon2.fetch(`${base}/api/auth/me`);
check('me: signed out after logout', (await res.json()).signedIn, false);

// --- Google sign-in without configuration ---
res = await anon.fetch(`${base}/api/auth/google`);
check('google: 503 when not configured', res.status, 503);

// --- Tier limits: shrink the limits so the test runs fast ---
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
await post(freeUser, '/api/auth/signup', { name: 'Free User', email: 'free@example.com', password: 'longenoughpassword' });
for (let i = 1; i <= 2; i += 1) {
  res = await post(freeUser, '/api/use/merge', {});
  check(`free limit: use ${i} allowed`, res.status, 200);
}
res = await post(freeUser, '/api/use/merge', {});
check('free limit: 3rd use refused', res.status, 429);
check('free limit: upgrade hint is premium', (await res.json()).upgrade, 'premium');

// Premium: 3 uses (the premium limit set above), then refused.
const premiumUser = jar();
const signupRes = await post(premiumUser, '/api/auth/signup', { name: 'Prem User', email: 'prem@example.com', password: 'longenoughpassword' });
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
check('admin users: phone visible to admin', asha.phone, '919988776655');
check('admin users: method is Email', asha.method, 'Email');
check('admin users: plan is free', asha.plan, 'free');

// Search filters the list.
res = await admin.fetch(`${base}/api/admin/users?search=prem@`);
check('admin users: search finds one', (await res.json()).users.length, 1);

// CSV export: headers, all three users, phone included.
res = await admin.fetch(`${base}/api/admin/users/export`);
check('csv: 200', res.status, 200);
check('csv: content type', (res.headers.get('content-type') || '').includes('text/csv'), true);
const csv = await res.text();
check('csv: header row', csv.split('\n')[0], 'name,email,phone,signup_method,plan,plan_expires_at,signup_date');
check('csv: contains asha email', csv.includes('asha@example.com'), true);
check('csv: contains asha phone', csv.includes('919988776655'), true);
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

await new Promise((resolve) => server.close(resolve));
db.close();
await rm(dir, { recursive: true, force: true });

console.log(`\nAuth: ${failures.length === 0 ? 'all checks passed' : `FAILURES: ${failures.join(', ')}`}`);
if (failures.length > 0) process.exit(1);
