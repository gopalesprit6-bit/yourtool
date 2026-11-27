import { Router } from 'express';
import crypto from 'node:crypto';
import { requireUser } from './auth.js';
import { PLANS, activatePlan } from './users.js';

// Razorpay checkout — built, but switched OFF until the merchant keys
// are in .env. No real payment is ever taken without them, and no test
// keys are used to collect money. What Gopal needs: a Razorpay
// merchant account, KYC, and RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET
// (via the Secure Vault, never in chat or in code).
//
// Flow: the browser asks for an order, pays with Razorpay Checkout,
// then sends the payment details back here. Only a payment whose
// signature checks out against the secret activates Premium.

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

export function paymentsRouter(db, { sessionSecret = '' } = {}) {
  const router = Router();
  const userOnly = requireUser(db, sessionSecret);

  router.get('/payments/status', (req, res) => {
    res.json({
      configured: isPaymentsConfigured(),
      plans: Object.values(PLANS).map((plan) => ({
        key: plan.key,
        days: plan.days,
        amountPaise: plan.amountPaise,
        price: plan.price,
        label: plan.label,
      })),
    });
  });

  router.post('/payments/order', userOnly, async (req, res) => {
    const { plan: planKey } = req.body ?? {};
    const plan = PLANS[planKey];
    if (!plan) {
      return res.status(400).json({ error: 'Choose a plan: monthly or yearly.' });
    }
    if (!isPaymentsConfigured()) {
      return res.status(503).json({
        error: 'Payments are not set up yet. Please try again later.',
        configured: false,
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
          receipt: `pdfkaro_${req.userId}_${Date.now()}`,
        }),
      });
      if (!orderRes.ok) {
        console.error('Razorpay order failed:', orderRes.status);
        return res.status(502).json({ error: 'Could not start the payment. Please try again.' });
      }
      const order = await orderRes.json();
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

  router.post('/payments/verify', userOnly, (req, res) => {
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
    if (order.status === 'paid') {
      return res.json({ ok: true, alreadyPaid: true });
    }
    const ok = verifyRazorpaySignature(
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      process.env.RAZORPAY_KEY_SECRET || '',
    );
    if (!ok) {
      return res.status(400).json({ error: 'Payment could not be verified.' });
    }
    db.prepare('UPDATE orders SET status = ? WHERE id = ?').run('paid', order.id);
    const user = activatePlan(db, req.userId, order.plan);
    res.json({ ok: true, plan: 'premium', planExpiresAt: user.plan_expires_at });
  });

  return router;
}
