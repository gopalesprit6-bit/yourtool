// Razorpay checkout checks. No test ever talks to Razorpay: the
// Razorpay API is mocked with a delegating fetch (real network only
// for the test server itself), and payment verification is checked
// with a known HMAC secret and order rows written straight into the
// test database. The webhook and the admin orders router are checked
// the same way. Exits non-zero if any check fails.
//
//   node tests/test-payments.mjs
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import { createApp } from '../server/server.js';
import { verifyRazorpaySignature } from '../server/routes-payments.js';
import { adminOrdersRouter } from '../server/routes-admin-orders.js';
import {
  activatePlan,
  createUser,
  findUserById,
  hashUserPassword,
  userPublic,
} from '../server/users.js';

delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;
delete process.env.RAZORPAY_WEBHOOK_SECRET;

const failures = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`);
  if (!passed) failures.push(name);
}

// --- Signature verification (unit level) ---
const secret = 'test-secret';
const webhookSecret = 'webhook-test-secret';
const orderId = 'order_test123';
const paymentId = 'pay_test456';
const goodSignature = crypto
  .createHmac('sha256', secret)
  .update(`${orderId}|${paymentId}`)
  .digest('hex');
check('signature: correct one passes', verifyRazorpaySignature(orderId, paymentId, goodSignature, secret), true);
check('signature: wrong one fails', verifyRazorpaySignature(orderId, paymentId, '0'.repeat(64), secret), false);
check('signature: missing fields fail', verifyRazorpaySignature(orderId, paymentId, goodSignature, ''), false);

// --- Routes ---
process.env.RAZORPAY_KEY_SECRET = secret; // only the secret: the order endpoint still says "not set up"
const dir = await mkdtemp(path.join(os.tmpdir(), 'yourtool-pay-'));
const dbPath = path.join(dir, 'test.db');
const app = createApp({ dbPath, sessionSecret: 'test-secret' });
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;
const db = app.locals.db;

// Columns the coordinator's migration adds (orders) and the terms
// column: add them here too, so this file also passes on a database
// opened before the migration lands. Each ALTER is ignored when the
// column already exists.
for (const sql of [
  'ALTER TABLE orders ADD COLUMN razorpay_payment_id TEXT',
  'ALTER TABLE orders ADD COLUMN updated_at TEXT',
  'ALTER TABLE orders ADD COLUMN refund_status TEXT',
  'ALTER TABLE users ADD COLUMN terms_accepted_at TEXT',
]) {
  try {
    db.exec(sql);
  } catch {
    // Column already exists.
  }
}

// Tiny cookie jar: one jar per "browser", so each test user keeps
// their own session.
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

// --- Mock Razorpay: every api.razorpay.com call is answered here;
// anything else (the test server itself) goes to the real fetch. ---
const realFetch = globalThis.fetch;
let mockOrderMismatch = false;
let mockOrderCount = 0;
const paymentFixtures = new Map(); // payment id -> Razorpay payment body
globalThis.fetch = async (url, options = {}) => {
  const target = String(url);
  if (!target.startsWith('https://api.razorpay.com/v1/')) return realFetch(url, options);
  if (target === 'https://api.razorpay.com/v1/orders' && options.method === 'POST') {
    const asked = JSON.parse(options.body);
    mockOrderCount += 1;
    const body = mockOrderMismatch
      ? { id: `order_mock_${mockOrderCount}`, amount: 1, status: 'created' }
      : { id: `order_mock_${mockOrderCount}`, amount: asked.amount, currency: 'INR', status: 'created' };
    return { ok: true, status: 200, json: async () => body };
  }
  const refundMatch = target.match(/^https:\/\/api\.razorpay\.com\/v1\/payments\/([^/]+)\/refund$/);
  if (refundMatch && options.method === 'POST') {
    return {
      ok: true,
      status: 200,
      json: async () => ({ id: 'rfnd_test123', payment_id: refundMatch[1], status: 'processed' }),
    };
  }
  const paymentMatch = target.match(/^https:\/\/api\.razorpay\.com\/v1\/payments\/([^/]+)$/);
  if (paymentMatch && (!options.method || options.method === 'GET')) {
    const payId = paymentMatch[1];
    if (paymentFixtures.has(payId)) {
      return { ok: true, status: 200, json: async () => paymentFixtures.get(payId) };
    }
    // No fixture: answer as if Razorpay captured the newest unpaid order.
    const latest = db
      .prepare("SELECT * FROM orders WHERE status = 'created' ORDER BY id DESC LIMIT 1")
      .get();
    return {
      ok: true,
      status: 200,
      json: async () => ({
        id: payId,
        status: 'captured',
        amount: latest ? latest.amount_paise : 9900,
        currency: 'INR',
        order_id: latest ? latest.razorpay_order_id : orderId,
      }),
    };
  }
  return { ok: false, status: 404, json: async () => ({}) };
};

// Sign up first: payments need a signed-in user.
const buyer = jar();
let res = await post(buyer, '/api/auth/signup', {
  name: 'Buyer',
  email: 'buyer@example.com',
  password: 'longenoughpassword',
  termsAccepted: true,
});
check('payments: signup ok', res.status, 201);
const userId = (await res.json()).user.id;

res = await buyer.fetch(`${base}/api/payments/status`);
const status = await res.json();
check('payments: status says not configured', status.configured, false);
check('payments: monthly plan listed', status.plans.find((p) => p.key === 'monthly')?.amountPaise, 9900);
check('payments: yearly plan listed', status.plans.find((p) => p.key === 'yearly')?.amountPaise, 79900);

res = await post(buyer, '/api/payments/order', { plan: 'monthly' });
check('payments: order 503 without keys', res.status, 503);

res = await post(buyer, '/api/payments/order', { plan: 'weekly' });
check('payments: bad plan rejected', res.status, 400);

// Keys in, premium still off: the premium switch answers first.
process.env.RAZORPAY_KEY_ID = 'test-key-id';
res = await post(buyer, '/api/payments/order', { plan: 'monthly' });
check('payments: order 503 when premium disabled', res.status, 503);
db.prepare("UPDATE settings SET value = '1' WHERE key = 'premium_enabled'").run();

// Verify: unknown order, then a bad signature, then the real thing.
res = await post(buyer, '/api/payments/verify', {
  razorpay_order_id: 'order_nope',
  razorpay_payment_id: paymentId,
  razorpay_signature: goodSignature,
});
check('payments: unknown order is 404', res.status, 404);

db.prepare(
  'INSERT INTO orders (user_id, razorpay_order_id, plan, amount_paise, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
).run(userId, orderId, 'monthly', 9900, 'created', new Date().toISOString());

res = await post(buyer, '/api/payments/verify', {
  razorpay_order_id: orderId,
  razorpay_payment_id: paymentId,
  razorpay_signature: '0'.repeat(64),
});
check('payments: bad signature rejected', res.status, 400);

res = await post(buyer, '/api/payments/verify', {
  razorpay_order_id: orderId,
  razorpay_payment_id: paymentId,
  razorpay_signature: goodSignature,
});
check('payments: good signature accepted', res.status, 200);
const verified = await res.json();
check('payments: plan is premium', verified.plan, 'premium');
check('payments: expiry set', Boolean(verified.planExpiresAt), true);

res = await buyer.fetch(`${base}/api/auth/me`);
check('payments: account reads as premium', (await res.json()).user.plan, 'premium');
check(
  'payments: order marked paid',
  db.prepare('SELECT status FROM orders WHERE razorpay_order_id = ?').get(orderId).status,
  'paid',
);
check(
  'payments: payment id stored on order',
  db.prepare('SELECT razorpay_payment_id FROM orders WHERE razorpay_order_id = ?').get(orderId)
    .razorpay_payment_id,
  paymentId,
);

// A second verify of the same (already paid) order is a no-op, not a double charge.
res = await post(buyer, '/api/payments/verify', {
  razorpay_order_id: orderId,
  razorpay_payment_id: paymentId,
  razorpay_signature: goodSignature,
});
check('payments: repeat verify is ok', res.status, 200);
check('payments: repeat verify flagged', (await res.json()).alreadyPaid, true);

// The signature is checked before the already-paid shortcut: a bad
// signature on a paid order is a 400, not an alreadyPaid.
res = await post(buyer, '/api/payments/verify', {
  razorpay_order_id: orderId,
  razorpay_payment_id: paymentId,
  razorpay_signature: '0'.repeat(64),
});
check('payments: bad signature on paid order is 400', res.status, 400);

// A Premium user cannot buy Premium again.
res = await post(buyer, '/api/payments/order', { plan: 'monthly' });
check('payments: already-premium order is 400', res.status, 400);
check(
  'payments: already-premium message names the plan',
  (await res.json()).error.includes('already have Premium'),
  true,
);

// --- Webhook ---
process.env.RAZORPAY_WEBHOOK_SECRET = webhookSecret;
function webhookSignature(raw) {
  return crypto.createHmac('sha256', webhookSecret).update(raw).digest('hex');
}
async function postWebhook(payload, { signature = null, omitSignature = false } = {}) {
  const raw = JSON.stringify(payload);
  const headers = { 'Content-Type': 'application/json' };
  if (!omitSignature) headers['x-razorpay-signature'] = signature ?? webhookSignature(raw);
  return buyer.fetch(`${base}/api/payments/webhook`, { method: 'POST', headers, body: raw });
}

res = await postWebhook({ event: 'payment.authorized', payload: {} });
check('webhook: unknown event is 200', res.status, 200);

res = await postWebhook(
  { event: 'payment.captured', payload: { payment: { entity: { id: 'pay_x', order_id: orderId } } } },
  { signature: '0'.repeat(64) },
);
check('webhook: bad signature is 401', res.status, 401);

res = await postWebhook({ event: 'payment.captured', payload: {} }, { omitSignature: true });
check('webhook: missing signature is 401', res.status, 401);

delete process.env.RAZORPAY_WEBHOOK_SECRET;
res = await postWebhook({ event: 'payment.captured', payload: {} });
check('webhook: missing secret is 401', res.status, 401);
process.env.RAZORPAY_WEBHOOK_SECRET = webhookSecret;

// payment.captured activates an unpaid order for a fresh user.
const second = jar();
res = await post(second, '/api/auth/signup', {
  name: 'Second Buyer',
  email: 'second@example.com',
  password: 'longenoughpassword',
  termsAccepted: true,
});
check('webhook: second user signup ok', res.status, 201);
const secondId = (await res.json()).user.id;
db.prepare(
  'INSERT INTO orders (user_id, razorpay_order_id, plan, amount_paise, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
).run(secondId, 'order_webhook_1', 'monthly', 9900, 'created', new Date().toISOString());
res = await postWebhook({
  event: 'payment.captured',
  payload: { payment: { entity: { id: 'pay_webhook_1', order_id: 'order_webhook_1', status: 'captured' } } },
});
check('webhook: captured is 200', res.status, 200);
check(
  'webhook: captured order marked paid',
  db.prepare('SELECT status FROM orders WHERE razorpay_order_id = ?').get('order_webhook_1').status,
  'paid',
);
check(
  'webhook: captured stores payment id',
  db.prepare('SELECT razorpay_payment_id FROM orders WHERE razorpay_order_id = ?').get('order_webhook_1')
    .razorpay_payment_id,
  'pay_webhook_1',
);
res = await second.fetch(`${base}/api/auth/me`);
check('webhook: captured activates premium', (await res.json()).user.plan, 'premium');

// payment.failed records the failure on the order.
db.prepare(
  'INSERT INTO orders (user_id, razorpay_order_id, plan, amount_paise, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
).run(secondId, 'order_webhook_2', 'monthly', 9900, 'created', new Date().toISOString());
res = await postWebhook({
  event: 'payment.failed',
  payload: { payment: { entity: { id: 'pay_webhook_2', order_id: 'order_webhook_2', status: 'failed' } } },
});
check('webhook: failed is 200', res.status, 200);
check(
  'webhook: failed order marked failed',
  db.prepare('SELECT status FROM orders WHERE razorpay_order_id = ?').get('order_webhook_2').status,
  'failed',
);

// A captured event must verify against Razorpay before it
// activates — the signed event alone is not proof the money matches
// this order. Wrong amount, wrong currency, or a payment Razorpay
// has not captured must all leave the order (and the plan) alone.
const checkUser = jar();
res = await post(checkUser, '/api/auth/signup', {
  name: 'Webhook Check',
  email: 'webhook-check@example.com',
  password: 'longenoughpassword',
  termsAccepted: true,
});
check('webhook: check user signup ok', res.status, 201);
const checkId = (await res.json()).user.id;
for (const [order, pay, fixture] of [
  [
    'order_webhook_3',
    'pay_webhook_3',
    { id: 'pay_webhook_3', status: 'captured', amount: 100, currency: 'INR', order_id: 'order_webhook_3' },
  ],
  [
    'order_webhook_4',
    'pay_webhook_4',
    { id: 'pay_webhook_4', status: 'captured', amount: 9900, currency: 'USD', order_id: 'order_webhook_4' },
  ],
  [
    'order_webhook_5',
    'pay_webhook_5',
    { id: 'pay_webhook_5', status: 'authorized', amount: 9900, currency: 'INR', order_id: 'order_webhook_5' },
  ],
]) {
  db.prepare(
    'INSERT INTO orders (user_id, razorpay_order_id, plan, amount_paise, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(checkId, order, 'monthly', 9900, 'created', new Date().toISOString());
  paymentFixtures.set(pay, fixture);
  res = await postWebhook({
    event: 'payment.captured',
    payload: { payment: { entity: { id: pay, order_id: order, status: fixture.status } } },
  });
  check(`webhook: ${order} bad payment is 200`, res.status, 200);
  check(
    `webhook: ${order} bad payment stays created`,
    db.prepare('SELECT status FROM orders WHERE razorpay_order_id = ?').get(order).status,
    'created',
  );
}
res = await checkUser.fetch(`${base}/api/auth/me`);
check('webhook: bad payments leave user free', (await res.json()).user.plan, 'free');

// A failure event for an order that already paid must not drag it
// back to failed — only an order still waiting ('created') can fail.
res = await postWebhook({
  event: 'payment.failed',
  payload: { payment: { entity: { id: 'pay_webhook_1', order_id: 'order_webhook_1', status: 'failed' } } },
});
check('webhook: failed on paid order is 200', res.status, 200);
check(
  'webhook: failed on paid order stays paid',
  db.prepare('SELECT status FROM orders WHERE razorpay_order_id = ?').get('order_webhook_1').status,
  'paid',
);

// --- Order reuse: a second order within 30 minutes pays the first. ---
const third = jar();
res = await post(third, '/api/auth/signup', {
  name: 'Third Buyer',
  email: 'third@example.com',
  password: 'longenoughpassword',
  termsAccepted: true,
});
check('payments: third user signup ok', res.status, 201);
const thirdId = (await res.json()).user.id;
res = await post(third, '/api/payments/order', { plan: 'monthly' });
check('payments: first order ok', res.status, 200);
const firstOrderId = (await res.json()).orderId;
res = await post(third, '/api/payments/order', { plan: 'monthly' });
check('payments: second order within 30 min ok', res.status, 200);
const secondOrder = await res.json();
check('payments: second order reuses the first', secondOrder.orderId, firstOrderId);
check('payments: reuse flagged', secondOrder.reused, true);

// A Razorpay order that does not match the plan is refused.
mockOrderMismatch = true;
const seventh = jar();
await post(seventh, '/api/auth/signup', {
  name: 'Seventh Buyer',
  email: 'seventh@example.com',
  password: 'longenoughpassword',
  termsAccepted: true,
});
res = await post(seventh, '/api/payments/order', { plan: 'monthly' });
check('payments: mismatched Razorpay order rejected', res.status, 502);
mockOrderMismatch = false;

// --- Rate limits: 10 orders and 20 verifies per user per hour. ---
const fourth = jar();
await post(fourth, '/api/auth/signup', {
  name: 'Fourth Buyer',
  email: 'fourth@example.com',
  password: 'longenoughpassword',
  termsAccepted: true,
});
let lastOrderStatus = 0;
for (let i = 1; i <= 11; i += 1) {
  res = await post(fourth, '/api/payments/order', { plan: 'monthly' });
  lastOrderStatus = res.status;
  if (i <= 10) check(`payments: order rate limit allows attempt ${i}`, res.status, 200);
}
check('payments: 11th order in an hour is 429', lastOrderStatus, 429);

const fifth = jar();
res = await post(fifth, '/api/auth/signup', {
  name: 'Fifth Buyer',
  email: 'fifth@example.com',
  password: 'longenoughpassword',
  termsAccepted: true,
});
const fifthId = (await res.json()).user.id;
db.prepare(
  'INSERT INTO orders (user_id, razorpay_order_id, plan, amount_paise, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
).run(fifthId, 'order_ratelimit', 'monthly', 9900, 'created', new Date().toISOString());
let lastVerifyStatus = 0;
for (let i = 1; i <= 21; i += 1) {
  res = await post(fifth, '/api/payments/verify', {
    razorpay_order_id: 'order_ratelimit',
    razorpay_payment_id: 'pay_ratelimit',
    razorpay_signature: '0'.repeat(64),
  });
  lastVerifyStatus = res.status;
  if (i <= 20) check(`payments: verify rate limit allows attempt ${i}`, res.status, 400);
}
check('payments: 21st verify in an hour is 429', lastVerifyStatus, 429);

// --- Verify cross-check: a payment Razorpay has not captured is refused. ---
const sixth = jar();
res = await post(sixth, '/api/auth/signup', {
  name: 'Sixth Buyer',
  email: 'sixth@example.com',
  password: 'longenoughpassword',
  termsAccepted: true,
});
const sixthId = (await res.json()).user.id;
db.prepare(
  'INSERT INTO orders (user_id, razorpay_order_id, plan, amount_paise, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
).run(sixthId, 'order_not_captured', 'monthly', 9900, 'created', new Date().toISOString());
paymentFixtures.set('pay_not_captured', {
  id: 'pay_not_captured',
  status: 'authorized',
  amount: 9900,
  currency: 'INR',
  order_id: 'order_not_captured',
});
const notCapturedSig = crypto
  .createHmac('sha256', secret)
  .update('order_not_captured|pay_not_captured')
  .digest('hex');
res = await post(sixth, '/api/payments/verify', {
  razorpay_order_id: 'order_not_captured',
  razorpay_payment_id: 'pay_not_captured',
  razorpay_signature: notCapturedSig,
});
check('payments: non-captured payment rejected', res.status, 400);
check(
  'payments: non-captured order stays created',
  db.prepare('SELECT status FROM orders WHERE razorpay_order_id = ?').get('order_not_captured').status,
  'created',
);
res = await sixth.fetch(`${base}/api/auth/me`);
check('payments: non-captured user stays free', (await res.json()).user.plan, 'free');

// --- users.js: renewal, expiry display, terms, password cost ---
const renewUser = createUser(db, {
  name: 'Renew',
  email: 'renew@example.com',
  passwordHash: 'x',
  termsAcceptedAt: '2026-11-29T00:00:00.000Z',
});
check(
  'users: terms accepted stored',
  db.prepare('SELECT terms_accepted_at FROM users WHERE id = ?').get(renewUser.id).terms_accepted_at,
  '2026-11-29T00:00:00.000Z',
);
check(
  'users: password hash uses cost 12',
  (await hashUserPassword('a-long-password-123')).startsWith('$2b$12$'),
  true,
);
activatePlan(db, renewUser.id, 'monthly');
const tenDaysLeft = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
db.prepare('UPDATE users SET plan_expires_at = ? WHERE id = ?').run(tenDaysLeft, renewUser.id);
const renewed = activatePlan(db, renewUser.id, 'monthly');
check(
  'users: renewal extends from old expiry',
  Date.parse(renewed.plan_expires_at) - Date.parse(tenDaysLeft),
  30 * 24 * 60 * 60 * 1000,
);
check(
  'users: premium userPublic keeps expiry',
  Boolean(userPublic(findUserById(db, renewUser.id)).planExpiresAt),
  true,
);
db.prepare('UPDATE users SET plan_expires_at = ? WHERE id = ?').run(
  new Date(Date.now() - 1000).toISOString(),
  renewUser.id,
);
const expiredPublic = userPublic(findUserById(db, renewUser.id));
check('users: expired userPublic plan is free', expiredPublic.plan, 'free');
check('users: expired userPublic hides expiry', expiredPublic.planExpiresAt, null);

// --- Admin orders router (mounted here, as server.js will mount it) ---
db.prepare('INSERT INTO admin (username, password_hash) VALUES (?, ?)').run(
  'admin',
  bcrypt.hashSync('admin-password-123', 10),
);
const admin = jar();
res = await post(admin, '/api/admin/login', { username: 'admin', password: 'admin-password-123' });
check('admin orders: admin login ok', res.status, 200);

const adminApp = express();
adminApp.use(express.json());
adminApp.use('/api/admin', adminOrdersRouter(db, { sessionSecret: 'test-secret' }));
const adminServer = await new Promise((resolve) => {
  const s = adminApp.listen(0, '127.0.0.1', () => resolve(s));
});
const adminBase = `http://127.0.0.1:${adminServer.address().port}`;

res = await admin.fetch(`${adminBase}/api/admin/orders`);
check('admin orders: list ok', res.status, 200);
const ordersBody = await res.json();
const webhookOrder = ordersBody.orders.find((o) => o.razorpayOrderId === 'order_webhook_1');
check('admin orders: webhook order listed', Boolean(webhookOrder), true);
check('admin orders: buyer email joined', webhookOrder?.email, 'second@example.com');
check('admin orders: payment id listed', webhookOrder?.razorpayPaymentId, 'pay_webhook_1');
check('admin orders: newest first', ordersBody.orders[0].id > ordersBody.orders.at(-1).id, true);

const anon = jar();
res = await anon.fetch(`${adminBase}/api/admin/orders`);
check('admin orders: anon gets 401', res.status, 401);

// Refund the webhook order: paid, with a payment id.
const webhookOrderId = db
  .prepare('SELECT id FROM orders WHERE razorpay_order_id = ?')
  .get('order_webhook_1').id;
res = await admin.fetch(`${adminBase}/api/admin/orders/${webhookOrderId}/refund`, { method: 'POST' });
check('admin orders: refund ok', res.status, 200);
check('admin orders: refund id returned', (await res.json()).refundId, 'rfnd_test123');
check(
  'admin orders: refunded status stored',
  db.prepare('SELECT status FROM orders WHERE id = ?').get(webhookOrderId).status,
  'refunded',
);
res = await second.fetch(`${base}/api/auth/me`);
check('admin orders: refund frees the plan', (await res.json()).user.plan, 'free');

// A paid order with no payment id cannot be refunded.
db.prepare(
  'INSERT INTO orders (user_id, razorpay_order_id, plan, amount_paise, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
).run(thirdId, 'order_no_payment', 'monthly', 9900, 'paid', new Date().toISOString());
const noPayId = db.prepare('SELECT id FROM orders WHERE razorpay_order_id = ?').get('order_no_payment').id;
res = await admin.fetch(`${adminBase}/api/admin/orders/${noPayId}/refund`, { method: 'POST' });
check('admin orders: refund without payment id is 400', res.status, 400);

// An unpaid order cannot be refunded either.
const unpaidId = db
  .prepare('SELECT id FROM orders WHERE razorpay_order_id = ?')
  .get('order_not_captured').id;
res = await admin.fetch(`${adminBase}/api/admin/orders/${unpaidId}/refund`, { method: 'POST' });
check('admin orders: refund of unpaid order is 400', res.status, 400);

res = await admin.fetch(`${adminBase}/api/admin/orders/999999/refund`, { method: 'POST' });
check('admin orders: refund of unknown order is 404', res.status, 404);

globalThis.fetch = realFetch;
delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;
delete process.env.RAZORPAY_WEBHOOK_SECRET;
await new Promise((resolve) => adminServer.close(resolve));
await new Promise((resolve) => server.close(resolve));
db.close();
await rm(dir, { recursive: true, force: true });

console.log(`\nPayments: ${failures.length === 0 ? 'all checks passed' : `FAILURES: ${failures.join(', ')}`}`);
if (failures.length > 0) process.exit(1);
