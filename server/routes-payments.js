import { Router } from 'express';
import crypto from 'node:crypto';
import { requireUser } from './auth.js';
import { readSettings } from './limits.js';
import { getPlans, activatePlan, findUserById, isPremium } from './users.js';
import { withTransaction } from './db.js';

// Razorpay checkout — built, but switched OFF until the merchant keys
// are in .env. No real payment is ever taken without them, and no test
// keys are used to collect money. What Gopal needs: a Razorpay
// merchant account, KYC, and RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET
// (via the Secure Vault, never in chat or in code).
//
// Flow: the browser asks for an order, pays with Razorpay Checkout,
// then sends the payment details back here. Only a payment whose
// signature checks out against the secret — and whose details match
// what Razorpay itself reports for that payment — activates Premium.
// Razorpay also tells us about payments through a webhook, so a
// payment that never comes back to the browser still activates.

export function verifyRazorpaySignature(orderId, paymentId, signature, secret) {
  if (!orderId || !paymentId || !signature || !secret) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const givenBuf = Buffer.from(String(signature), 'utf8');
  if (expectedBuf.length !== givenBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, givenBuf);
}

function isPaymentsConfigured() {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

// Per-user rate limits, kept in memory like the login guard in
// auth.js (there is no shared createRateLimiter there, so this follows
// the same Map-and-window shape): a fixed number of attempts per user
// per hour, then 429 until the window passes. Keyed by user id, never
// by IP, so one shared network cannot lock out — or impersonate —
// another user.
function createUserRateLimiter(maxAttempts, windowMs) {
  const attempts = new Map(); // userId -> { count, firstAt }
  return (req, res, next) => {
    const now = Date.now();
    const entry = attempts.get(req.userId);
    if (entry && now - entry.firstAt > windowMs) attempts.delete(req.userId);
    const current = attempts.get(req.userId);
    if (current && current.count >= maxAttempts) {
      return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
    }
    if (current) current.count += 1;
    else attempts.set(req.userId, { count: 1, firstAt: now });
    next();
  };
}

// The webhook signature is an HMAC over the raw request body, not
// over the parsed JSON — re-serialising would change the bytes and
// break the check. server.js mounts express.raw() on the webhook path
// before the JSON parser, so req.body is a Buffer there; when it
// arrives already parsed (tests), fall back to its compact JSON form.
function verifyWebhookSignature(rawBody, signature, secret) {
  if (!rawBody || !signature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const givenBuf = Buffer.from(String(signature), 'utf8');
  if (expectedBuf.length !== givenBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, givenBuf);
}

function rawWebhookBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8');
  return Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
}

// Asks Razorpay what it knows about a payment. Returns the payment
// object, or null when Razorpay cannot be reached or says no.
async function fetchPaymentFromRazorpay(paymentId) {
  try {
    const auth = Buffer.from(
      `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`,
    ).toString('base64');
    const res = await fetch(`https://api.razorpay.com/v1/payments/${paymentId}`, {
      headers: { Authorization: `Basic ${auth}` },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export function paymentsRouter(db, { sessionSecret = '' } = {}) {
  const router = Router();
  const userOnly = requireUser(db, sessionSecret);
  const orderLimiter = createUserRateLimiter(10, 60 * 60 * 1000);
  const verifyLimiter = createUserRateLimiter(20, 60 * 60 * 1000);

  router.get('/payments/status', (req, res) => {
    res.json({
      configured: isPaymentsConfigured(),
      plans: Object.values(getPlans(db)).map((plan) => ({
        key: plan.key,
        days: plan.days,
        amountPaise: plan.amountPaise,
        price: plan.price,
        label: plan.label,
      })),
    });
  });

  router.post('/payments/order', userOnly, orderLimiter, async (req, res) => {
    const { plan: planKey } = req.body ?? {};
    // The price is read fresh from the settings table on every
    // order, so a price the admin just changed is what Razorpay
    // is asked for — never a stale hardcoded amount.
    const plan = getPlans(db)[planKey];
    if (!plan) {
      return res.status(400).json({ error: 'Choose a plan: monthly or yearly.' });
    }
    // Premium can be switched off by the admin (settings), even when
    // the keys are in place.
    if (!readSettings(db).premiumEnabled) {
      return res.status(503).json({ error: 'Premium is not available right now. Please try again later.' });
    }
    const user = findUserById(db, req.userId);
    if (user && isPremium(user)) {
      const until = new Date(user.plan_expires_at).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
      });
      return res.status(400).json({ error: `You already have Premium until ${until}` });
    }
    if (!isPaymentsConfigured()) {
      return res.status(503).json({
        error: 'Payments are not set up yet. Please try again later.',
        configured: false,
      });
    }
    // A recent unpaid order for the same plan is reused instead of
    // opening another Razorpay order — a double-click or a retry
    // within 30 minutes pays the same order, not a new one.
    const recent = db
      .prepare(
        "SELECT * FROM orders WHERE user_id = ? AND plan = ? AND status = 'created' AND created_at >= ? " +
          'ORDER BY id DESC LIMIT 1',
      )
      .get(req.userId, planKey, new Date(Date.now() - 30 * 60 * 1000).toISOString());
    if (recent) {
      return res.json({
        orderId: recent.razorpay_order_id,
        amount: recent.amount_paise,
        currency: 'INR',
        keyId: process.env.RAZORPAY_KEY_ID,
        plan: planKey,
        reused: true,
      });
    }
    try {
      const auth = Buffer.from(
        `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`,
      ).toString('base64');
      const orderRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
        body: JSON.stringify({
          amount: plan.amountPaise,
          currency: 'INR',
          receipt: `yourtool_${req.userId}_${Date.now()}`,
        }),
      });
      if (!orderRes.ok) {
        console.error('Razorpay order failed:', orderRes.status);
        return res.status(502).json({ error: 'Could not start the payment. Please try again.' });
      }
      const order = await orderRes.json();
      // Trust nothing about the order Razorpay made until it matches
      // the plan that was asked for: right amount, right state.
      if (order.amount !== plan.amountPaise || order.status !== 'created') {
        console.error('Razorpay order mismatch:', order.id, order.amount, order.status);
        return res.status(502).json({ error: 'Could not start the payment. Please try again.' });
      }
      db.prepare(
        'INSERT INTO orders (user_id, razorpay_order_id, plan, amount_paise, status, created_at) ' +
          'VALUES (?, ?, ?, ?, ?, ?)',
      ).run(req.userId, order.id, planKey, plan.amountPaise, 'created', new Date().toISOString());
      res.json({
        orderId: order.id,
        amount: plan.amountPaise,
        currency: 'INR',
        keyId: process.env.RAZORPAY_KEY_ID,
        plan: planKey,
      });
    } catch (err) {
      console.error('Razorpay order failed:', err.message);
      res.status(502).json({ error: 'Could not start the payment. Please try again.' });
    }
  });

  router.post('/payments/verify', userOnly, verifyLimiter, async (req, res) => {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body ?? {};
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ error: 'Payment details are incomplete.' });
    }
    const order = db
      .prepare('SELECT * FROM orders WHERE razorpay_order_id = ?')
      .get(razorpay_order_id);
    if (!order || order.user_id !== req.userId) {
      return res.status(404).json({ error: 'Order not found.' });
    }
    // The signature is checked first — even for an order that is
    // already paid, so a forged "already paid" reply cannot heal a
    // plan into existence.
    const ok = verifyRazorpaySignature(
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      process.env.RAZORPAY_KEY_SECRET || '',
    );
    if (!ok) {
      return res.status(400).json({ error: 'Payment could not be verified.' });
    }
    if (order.status === 'paid') {
      // Self-healing: the order was paid (by the webhook, say) but the
      // plan never switched on. Switch it on now, once.
      const user = findUserById(db, req.userId);
      if (user && !isPremium(user)) activatePlan(db, req.userId, order.plan);
      return res.json({ ok: true, alreadyPaid: true });
    }
    // The signature proves the browser did not invent the payment, but
    // only Razorpay can say whether the money actually arrived — and
    // for how much. Check with Razorpay before activating anything.
    const payment = await fetchPaymentFromRazorpay(razorpay_payment_id);
    if (
      !payment ||
      payment.status !== 'captured' ||
      payment.amount !== order.amount_paise ||
      payment.currency !== 'INR' ||
      payment.order_id !== razorpay_order_id
    ) {
      return res.status(400).json({ error: 'Payment could not be verified.' });
    }
    // Marking the order paid and switching the plan on happen together,
    // so one can never land without the other.
    const user = withTransaction(db, () => {
      db.prepare('UPDATE orders SET status = ?, razorpay_payment_id = ?, updated_at = ? WHERE id = ?').run(
        'paid',
        razorpay_payment_id,
        new Date().toISOString(),
        order.id,
      );
      return activatePlan(db, req.userId, order.plan);
    });
    res.json({ ok: true, plan: 'premium', planExpiresAt: user.plan_expires_at });
  });

  // Razorpay's server-to-server webhook. server.js mounts
  // express.raw() on this path before the JSON parser, so req.body is
  // the raw Buffer the signature was made over. No session is needed:
  // the signature is the authentication.
  router.post('/payments/webhook', async (req, res) => {
    const rawBody = rawWebhookBody(req);
    if (
      !verifyWebhookSignature(
        rawBody,
        req.headers['x-razorpay-signature'],
        process.env.RAZORPAY_WEBHOOK_SECRET || '',
      )
    ) {
      return res.status(401).json({ error: 'Invalid webhook signature.' });
    }
    let event;
    try {
      event = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return res.status(400).json({ error: 'Invalid webhook payload.' });
    }
    // Only the order id, payment id and status are ever trusted for
    // activation — nothing else in the event body.
    const entity = event?.payload?.payment?.entity;
    if (event.event === 'payment.captured' && entity?.order_id) {
      const order = db
        .prepare('SELECT * FROM orders WHERE razorpay_order_id = ?')
        .get(entity.order_id);
      if (!order) {
        console.error('Razorpay webhook: unknown order', entity.order_id);
      } else if (order.status !== 'paid') {
        // The signature proves Razorpay sent the event, but not that
        // the money matches this order — a captured event for a
        // different amount (or a stale replay) must not switch a
        // plan on. Ask Razorpay what it knows about the payment,
        // with exactly the same checks as POST /api/payments/verify,
        // before activating anything.
        const payment = await fetchPaymentFromRazorpay(entity.id);
        if (
          !payment ||
          payment.status !== 'captured' ||
          payment.amount !== order.amount_paise ||
          payment.currency !== 'INR' ||
          payment.order_id !== order.razorpay_order_id
        ) {
          console.error('Razorpay webhook: payment did not verify', entity.order_id);
        } else {
          try {
            withTransaction(db, () => {
              db.prepare(
                'UPDATE orders SET status = ?, razorpay_payment_id = ?, updated_at = ? WHERE id = ?',
              ).run('paid', entity.id, new Date().toISOString(), order.id);
              // The browser verify usually activates first; the webhook
              // only fills in when it did not, so a plan is never
              // extended twice for one payment.
              const user = findUserById(db, order.user_id);
              if (user && !isPremium(user)) activatePlan(db, order.user_id, order.plan);
            });
          } catch (err) {
            console.error('Razorpay webhook: could not activate order', order.id, err.message);
          }
        }
      }
    } else if (event.event === 'payment.failed' && entity?.order_id) {
      const order = db
        .prepare('SELECT * FROM orders WHERE razorpay_order_id = ?')
        .get(entity.order_id);
      if (order) {
        // Only an order still waiting for payment can fail. A paid
        // (or refunded) order that later gets a failure event — a
        // replay, or a second attempt on the same order — must keep
        // the status it earned.
        db.prepare(
          "UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND status = 'created'",
        ).run('failed', new Date().toISOString(), order.id);
      }
    } else {
      console.log('Ignoring Razorpay webhook event:', event.event);
    }
    return res.json({ ok: true });
  });

  return router;
}
