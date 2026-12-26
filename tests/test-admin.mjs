// Admin end-to-end checks. Starts the real app on ephemeral ports with
// a temporary database and temporary credentials — never the real .env
// or the real data/yourtool.db. Exits non-zero if any check fails.
//
//   node tests/test-admin.mjs
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createApp } from '../server/server.js';

const run = promisify(execFile);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(testsDir, '..');
const brand = JSON.parse(await readFile(path.join(root, 'config', 'brand.json'), 'utf8'));

const failures = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`);
  if (!passed) failures.push(name);
}

async function startApp(dbPath, secret) {
  // Each createApp call builds its own rate limiter, so instances are independent.
  const app = createApp({ dbPath, sessionSecret: secret });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return { app, server, base: `http://127.0.0.1:${server.address().port}` };
}

async function stopApp({ app, server }) {
  await new Promise((resolve) => server.close(resolve));
  app.locals.db.close();
}

async function login(base, username, password) {
  const res = await fetch(`${base}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, cookie: setCookie.split(';')[0] };
}

async function postEvent(base, tool, ok) {
  return fetch(`${base}/api/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tool, ok }),
  });
}

const tmp = await mkdtemp(path.join(os.tmpdir(), 'yourtool-admin-test-'));
try {
  const dbPath = path.join(tmp, 'yourtool-test.db');
  const envPath = path.join(tmp, '.env.test');
  const secret = 'test-secret-not-a-real-one';
  await writeFile(
    envPath,
    'ADMIN_USER=admin\nADMIN_PASSWORD=OldPassword123\nSESSION_SECRET=test-secret-not-a-real-one\n',
  );

  // The real setup script, pointed at the temporary files.
  const setup = await run(process.execPath, ['scripts/setup-admin.js'], {
    cwd: root,
    env: { ...process.env, YOURTOOL_ENV_PATH: envPath, YOURTOOL_DB_PATH: dbPath },
  });
  check('setup-admin prints ready message', setup.stdout.includes("Admin user 'admin' ready."), true);

  // --- Rate limiting, on its own app instance (fresh limiter) ---
  const limited = await startApp(dbPath, secret);
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const bad = await login(limited.base, 'admin', 'wrong-password');
    check(`bad login ${attempt} -> 401`, bad.status, 401);
  }
  const sixth = await login(limited.base, 'admin', 'wrong-password');
  check('6th bad login in the window -> 429', sixth.status, 429);
  await stopApp(limited);

  // --- Everything else, on a fresh instance (fresh limiter) ---
  const app = await startApp(dbPath, secret);
  const { base } = app;

  const site = await fetch(`${base}/api/site`);
  const siteBody = await site.json();
  check('GET /api/site returns brand name', siteBody.name, brand.name);
  check('GET /api/site returns tagline', siteBody.tagline, brand.tagline);

  const tools = await fetch(`${base}/api/tools`);
  const toolList = await tools.json();
  check('GET /api/tools lists 24 tools', toolList.length, 24);
  check('all tools start enabled', toolList.every((tool) => tool.enabled), true);

  const wrong = await login(base, 'admin', 'wrong-password');
  check('wrong login -> 401', wrong.status, 401);
  const unknownUser = await login(base, 'nobody', 'wrong-password');
  check('unknown username -> 401 (same as wrong password)', unknownUser.status, 401);

  const good = await login(base, 'admin', 'OldPassword123');
  check('right login -> 200', good.status, 200);
  check('right login sets session cookie', good.cookie.startsWith('yourtool_session='), true);
  const cookie = good.cookie;

  const authed = (url, options = {}) => {
    const headers = { ...(options.headers || {}), Cookie: cookie };
    return fetch(url, { ...options, headers });
  };

  const meAnon = await fetch(`${base}/api/admin/me`);
  check('admin API without a cookie -> 401', meAnon.status, 401);
  const me = await authed(`${base}/api/admin/me`);
  const meBody = await me.json();
  check('GET /api/admin/me -> 200', me.status, 200);
  check('GET /api/admin/me returns admin username', meBody.username, 'admin');

  const badTool = await postEvent(base, 'not-a-tool', true);
  check('POST /api/events with unknown tool -> 400', badTool.status, 400);
  const badOk = await postEvent(base, 'merge', 'yes');
  check('POST /api/events with non-boolean ok -> 400', badOk.status, 400);

  await postEvent(base, 'merge', true);
  await postEvent(base, 'merge', true);
  await postEvent(base, 'merge', true);
  await postEvent(base, 'merge', false);
  await postEvent(base, 'split', true);
  await postEvent(base, 'split', true);

  const statsRes = await authed(`${base}/api/admin/stats`);
  const stats = await statsRes.json();
  check('stats: total events', stats.totalEvents, 6);
  check('stats: merge uses in 30 days', stats.last30Days.merge, 4);
  check('stats: split uses in 7 days', stats.last7Days.split, 2);
  check('stats: merge success rate', stats.successRate.merge, 0.75);
  check('stats: recent events (newest first)', stats.recent.length, 6);
  check('stats: recent events carry tool/ok/time only', Object.keys(stats.recent[0]).sort().join(','), 'ok,time,tool');

  const toggleOff = await authed(`${base}/api/admin/tools/merge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: false }),
  });
  check('toggle merge off -> 200', toggleOff.status, 200);
  const toolsAfter = await (await fetch(`${base}/api/tools`)).json();
  check(
    'toggling a tool is reflected by GET /api/tools',
    toolsAfter.find((tool) => tool.slug === 'merge').enabled,
    false,
  );
  const toggleBadSlug = await authed(`${base}/api/admin/tools/nope`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: false }),
  });
  check('toggle unknown tool -> 404', toggleBadSlug.status, 404);
  const toggleBadValue = await authed(`${base}/api/admin/tools/merge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: 'no' }),
  });
  check('toggle with non-boolean enabled -> 400', toggleBadValue.status, 400);
  await authed(`${base}/api/admin/tools/merge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: true }),
  });

  const settings = await authed(`${base}/api/admin/settings`);
  const settingsBody = await settings.json();
  check('settings: brand name', settingsBody.brand.name, brand.name);
  check('settings: tools count', settingsBody.toolsCount, 24);
  check('settings: db path is the temp db', settingsBody.dbPath, dbPath);
  check('settings: port is a number', typeof settingsBody.port, 'number');
  check('settings: ads off by default', settingsBody.ads.adsEnabled, false);
  check('settings: premium off by default', settingsBody.ads.premiumEnabled, false);
  check('settings: anon daily limit default', settingsBody.ads.anonDailyLimit, 5);
  check('settings: free daily limit default', settingsBody.ads.freeDailyLimit, 15);
  check('settings: premium daily limit default', settingsBody.ads.premiumDailyLimit, 100);

  const settingsAnon = await fetch(`${base}/api/admin/settings`);
  check('settings without a cookie -> 401', settingsAnon.status, 401);

  const saveSettings = await authed(`${base}/api/admin/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adsEnabled: true, freeDailyLimit: 10 }),
  });
  check('update settings -> 200', saveSettings.status, 200);
  const savedBody = await saveSettings.json();
  check('saved settings: ads on', savedBody.ads.adsEnabled, true);
  check('saved settings: free limit changed', savedBody.ads.freeDailyLimit, 10);
  check('saved settings: premium limit untouched', savedBody.ads.premiumDailyLimit, 100);
  const siteAfter = await (await fetch(`${base}/api/site`)).json();
  check('ads flag reaches the public site endpoint', siteAfter.adsEnabled, true);

  const badSettings = await authed(`${base}/api/admin/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ freeDailyLimit: -1 }),
  });
  check('negative daily limit -> 400', badSettings.status, 400);
  const emptySettings = await authed(`${base}/api/admin/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  check('empty settings update -> 400', emptySettings.status, 400);
  await authed(`${base}/api/admin/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adsEnabled: false, freeDailyLimit: 5 }),
  });

  const shortPassword = await authed(`${base}/api/admin/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: 'OldPassword123', newPassword: 'short' }),
  });
  check('new password under 12 chars -> 400', shortPassword.status, 400);
  const elevenChars = await authed(`${base}/api/admin/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: 'OldPassword123', newPassword: 'ElevenChar1' }),
  });
  check('new password of 11 chars -> 400', elevenChars.status, 400);
  // bcrypt silently truncates past 72 bytes, so a longer password
  // would not be the password stored — rejected outright.
  const longPassword = await authed(`${base}/api/admin/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: 'OldPassword123', newPassword: 'a'.repeat(73) }),
  });
  check('new password over 72 bytes -> 400', longPassword.status, 400);
  const changed = await authed(`${base}/api/admin/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: 'OldPassword123', newPassword: 'NewPassword456' }),
  });
  check('change password -> 200', changed.status, 200);

  const oldLogin = await login(base, 'admin', 'OldPassword123');
  check('old password fails after change -> 401', oldLogin.status, 401);
  const newLogin = await login(base, 'admin', 'NewPassword456');
  check('new password works after change -> 200', newLogin.status, 200);
  check('new login sets a session cookie', newLogin.cookie.startsWith('yourtool_session='), true);

  // --- Admin orders: list + refund guards ---
  const db = app.app.locals.db;
  const buyer = db
    .prepare(
      "INSERT INTO users (name, email, password_hash, auth_provider, plan, created_at) VALUES (?, ?, ?, 'email', 'free', ?)",
    )
    .run('Order Buyer', 'buyer@example.com', 'x', new Date().toISOString());
  const unpaid = db
    .prepare(
      "INSERT INTO orders (user_id, razorpay_order_id, plan, amount_paise, status, created_at) VALUES (?, ?, 'monthly', 9900, 'created', ?)",
    )
    .run(buyer.lastInsertRowid, 'order_test_unpaid', new Date().toISOString());
  const paid = db
    .prepare(
      "INSERT INTO orders (user_id, razorpay_order_id, razorpay_payment_id, plan, amount_paise, status, created_at) VALUES (?, ?, ?, 'yearly', 79900, 'paid', ?)",
    )
    .run(buyer.lastInsertRowid, 'order_test_paid', 'pay_test_paid', new Date().toISOString());
  const ordersAnon = await fetch(`${base}/api/admin/orders`);
  check('orders without a cookie -> 401', ordersAnon.status, 401);
  const longReset = await fetch(`${base}/api/admin/users/${buyer.lastInsertRowid}/reset-password`, {
    method: 'POST',
    headers: { Cookie: newLogin.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ newPassword: 'a'.repeat(73) }),
  });
  check('admin user reset over 72 bytes -> 400', longReset.status, 400);
  const ordersRes = await fetch(`${base}/api/admin/orders`, {
    headers: { Cookie: newLogin.cookie },
  });
  check('orders list -> 200', ordersRes.status, 200);
  const ordersBody = await ordersRes.json();
  check('orders list has both orders', ordersBody.orders.length, 2);
  const listedPaid = ordersBody.orders.find((o) => o.razorpayOrderId === 'order_test_paid');
  check('orders list carries buyer email', listedPaid.email, 'buyer@example.com');
  check('orders list carries amount', listedPaid.amountPaise, 79900);
  check('orders list carries payment id', listedPaid.razorpayPaymentId, 'pay_test_paid');
  const refundUnpaid = await fetch(`${base}/api/admin/orders/${unpaid.lastInsertRowid}/refund`, {
    method: 'POST',
    headers: { Cookie: newLogin.cookie },
  });
  check('refund of unpaid order -> 400', refundUnpaid.status, 400);
  const refundMissing = await fetch(`${base}/api/admin/orders/99999/refund`, {
    method: 'POST',
    headers: { Cookie: newLogin.cookie },
  });
  check('refund of unknown order -> 404', refundMissing.status, 404);
  // No Razorpay keys in tests, so a real refund attempt fails at
  // Razorpay — the endpoint must answer 502, not crash or hang.
  const refundPaid = await fetch(`${base}/api/admin/orders/${paid.lastInsertRowid}/refund`, {
    method: 'POST',
    headers: { Cookie: newLogin.cookie },
  });
  check('refund without Razorpay keys -> 502', refundPaid.status, 502);

  const logout = await fetch(`${base}/api/admin/logout`, {
    method: 'POST',
    headers: { Cookie: newLogin.cookie },
  });
  check('logout -> 200', logout.status, 200);
  const meAfterLogout = await fetch(`${base}/api/admin/me`, {
    headers: { Cookie: newLogin.cookie },
  });
  check('session is dead after logout -> 401', meAfterLogout.status, 401);

  await stopApp(app);
} finally {
  await rm(tmp, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll admin checks passed.');
