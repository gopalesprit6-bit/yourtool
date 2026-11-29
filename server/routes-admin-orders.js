import { Router } from 'express';
import { requireAdmin } from './auth.js';
import { setPlan } from './users.js';

// Admin orders: every Razorpay order with its buyer, and refunds.
// Mounted at /api/admin by server.js, so the paths here are /orders
// and /orders/:id/refund. Everything here needs an admin session;
// refunding also talks to Razorpay, so it needs the merchant keys.
export function adminOrdersRouter(db, { sessionSecret = '' } = {}) {
  const router = Router();
  const adminOnly = requireAdmin(db, sessionSecret);

  router.get('/orders', adminOnly, (req, res) => {
    const rows = db
      .prepare(
        'SELECT o.*, u.email AS user_email, u.name AS user_name ' +
          'FROM orders o LEFT JOIN users u ON u.id = o.user_id ORDER BY o.id DESC',
      )
      .all();
    res.json({
      orders: rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        email: row.user_email ?? null,
        name: row.user_name ?? null,
        razorpayOrderId: row.razorpay_order_id,
        razorpayPaymentId: row.razorpay_payment_id ?? null,
        plan: row.plan,
        amountPaise: row.amount_paise,
        status: row.status,
        createdAt: row.created_at,
      })),
    });
  });

  router.post('/orders/:id/refund', adminOnly, async (req, res) => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(req.params.id));
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (!order.razorpay_payment_id || order.status !== 'paid') {
      return res.status(400).json({ error: 'Only a paid order with a payment can be refunded.' });
    }
    try {
      const auth = Buffer.from(
        `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`,
      ).toString('base64');
      const refundRes = await fetch(
        `https://api.razorpay.com/v1/payments/${order.razorpay_payment_id}/refund`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
          body: JSON.stringify({}),
        },
      );
      if (!refundRes.ok) {
        console.error('Razorpay refund failed:', refundRes.status);
        return res.status(502).json({ error: 'The refund could not be processed. Please try again.' });
      }
      const refund = await refundRes.json();
      db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(
        'refunded',
        new Date().toISOString(),
        order.id,
      );
      // A refunded plan is a free plan again — the buyer keeps the
      // account, just without Premium.
      setPlan(db, order.user_id, 'free');
      res.json({ ok: true, refundId: refund.id ?? null });
    } catch (err) {
      console.error('Razorpay refund failed:', err.message);
      res.status(502).json({ error: 'The refund could not be processed. Please try again.' });
    }
  });

  return router;
}
