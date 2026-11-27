// Razorpay checkout checks. No test ever talks to Razorpay: the
// order endpoint is checked for its "not set up" state, and the
// payment verification is checked with a known HMAC secret and an
// order row written straight into the test database. Exits non-zero
// if any check fails.
//
//   node tests/test-payments.mjs
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createApp } from '../server/server.js';
import { verifyRazorpaySignature } from '../server/routes-payments.js';

delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;

const failures = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`);
  if (!passed) failures.push(name);
}

// --- Signature verification (unit level) ---
const secret = 'test-secret';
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
const dir = await mkdtemp(path.join(os.tmpdir(), 'pdfkaro-pay-'));
const dbPath = path.join(dir, 'test.db');
const app = createApp({ dbPath, sessionSecret: 'test-secret' });
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;
const db = app.locals.db;

let cookie = '';
async function api(url, options = {}) {
  const res = await fetch(`${base}${url}`, {
    ...options,
    headers: { ...(options.headers || {}), ...(cookie ? { Cookie: cookie } : {}) },
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  return res;
}

// Sign up first: payments need a signed-in user.
let res = await api('/api/auth/signup', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: 'Buyer', email: 'buyer@example.com', password: 'longenoughpassword' }),
});
check('payments: signup ok', res.status, 201);
const userId = (await res.json()).user.id;

res = await api('/api/payments/status');
const status = await res.json();
check('payments: status says not configured', status.configured, false);
check('payments: monthly plan listed', status.plans.find((p) => p.key === 'monthly')?.amountPaise, 9900);
check('payments: yearly plan listed', status.plans.find((p) => p.key === 'yearly')?.amountPaise, 79900);

res = await api('/api/payments/order', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ plan: 'monthly' }),
});
check('payments: order 503 without keys', res.status, 503);

res = await api('/api/payments/order', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ plan: 'weekly' }),
});
check('payments: bad plan rejected', res.status, 400);

// Verify: unknown order, then a bad signature, then the real thing.
res = await api('/api/payments/verify', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    razorpay_order_id: 'order_nope',
    razorpay_payment_id: paymentId,
    razorpay_signature: goodSignature,
  }),
});
check('payments: unknown order is 404', res.status, 404);

db.prepare(
  'INSERT INTO orders (user_id, razorpay_order_id, plan, amount_paise, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
).run(userId, orderId, 'monthly', 9900, 'created', new Date().toISOString());

res = await api('/api/payments/verify', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: '0'.repeat(64),
  }),
});
check('payments: bad signature rejected', res.status, 400);

res = await api('/api/payments/verify', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: goodSignature,
  }),
});
check('payments: good signature accepted', res.status, 200);
const verified = await res.json();
check('payments: plan is premium', verified.plan, 'premium');
check('payments: expiry set', Boolean(verified.planExpiresAt), true);

res = await api('/api/auth/me');
check('payments: account reads as premium', (await res.json()).user.plan, 'premium');
check(
  'payments: order marked paid',
  db.prepare('SELECT status FROM orders WHERE razorpay_order_id = ?').get(orderId).status,
  'paid',
);

// A second verify of the same (already paid) order is a no-op, not a double charge.
res = await api('/api/payments/verify', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: goodSignature,
  }),
});
check('payments: repeat verify is ok', res.status, 200);
check('payments: repeat verify flagged', (await res.json()).alreadyPaid, true);

delete process.env.RAZORPAY_KEY_SECRET;
await new Promise((resolve) => server.close(resolve));
db.close();
await rm(dir, { recursive: true, force: true });

console.log(`\nPayments: ${failures.length === 0 ? 'all checks passed' : `FAILURES: ${failures.join(', ')}`}`);
if (failures.length > 0) process.exit(1);
