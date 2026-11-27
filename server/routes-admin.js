import { Router } from 'express';
import bcrypt from 'bcryptjs';
import {
  SESSION_COOKIE,
  createLoginGuard,
  createSession,
  deleteSession,
  hashPassword,
  readSessionCookie,
  requireAdmin,
  sessionCookieOptions,
  verifyAdminPassword,
} from './auth.js';
import { readBrand } from './brand.js';
import { readSettings } from './limits.js';
import { TOOLS } from './tools.js';

const genericLoginError = 'Invalid username or password';

// Admin API. Everything here needs a valid session except POST /login.
export function adminRouter(db, { sessionSecret = '', dbPath = '', port = 3000 } = {}) {
  const router = Router();
  const loginGuard = createLoginGuard();
  const adminOnly = requireAdmin(db, sessionSecret);

  router.post('/login', async (req, res) => {
    if (!loginGuard.allowed(req.ip)) {
      return res.status(429).json({ error: 'Too many login attempts. Try again later.' });
    }
    const { username, password } = req.body ?? {};
    const valid =
      typeof username === 'string' &&
      typeof password === 'string' &&
      (await verifyAdminPassword(db, username, password));
    if (!valid) {
      loginGuard.failed(req.ip);
      // Same message whether the username or the password was wrong.
      return res.status(401).json({ error: genericLoginError });
    }
    loginGuard.succeeded(req.ip);
    const session = createSession(db, sessionSecret);
    res.cookie(SESSION_COOKIE, session.cookieValue, sessionCookieOptions());
    res.json({ ok: true, username });
  });

  router.post('/logout', adminOnly, (req, res) => {
    deleteSession(db, readSessionCookie(req));
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  router.get('/me', adminOnly, (req, res) => {
    const admin = db.prepare('SELECT username FROM admin LIMIT 1').get();
    res.json({ username: admin ? admin.username : null });
  });

  router.get('/tools', adminOnly, (req, res) => {
    const rows = db.prepare('SELECT slug, name, enabled FROM tools ORDER BY rowid').all();
    res.json(rows.map((row) => ({ slug: row.slug, name: row.name, enabled: Boolean(row.enabled) })));
  });

  router.post('/tools/:slug', adminOnly, (req, res) => {
    const tool = TOOLS.find((item) => item.slug === req.params.slug);
    if (!tool) return res.status(404).json({ error: 'Unknown tool' });
    const { enabled } = req.body ?? {};
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ error: '"enabled" must be true or false' });
    }
    db.prepare('UPDATE tools SET enabled = ? WHERE slug = ?').run(enabled ? 1 : 0, tool.slug);
    res.json({ slug: tool.slug, name: tool.name, enabled });
  });

  router.get('/stats', adminOnly, (req, res) => {
    const since = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    const countsSince = (cutoff) => {
      const counts = Object.fromEntries(TOOLS.map((tool) => [tool.slug, 0]));
      const rows = db
        .prepare('SELECT tool, COUNT(*) AS n FROM events WHERE created_at >= ? GROUP BY tool')
        .all(cutoff);
      for (const row of rows) counts[row.tool] = row.n;
      return counts;
    };
    // Success rate per tool, 0–1 rounded to two decimals; null when a
    // tool has no recorded uses yet.
    const successRate = Object.fromEntries(TOOLS.map((tool) => [tool.slug, null]));
    const rateRows = db
      .prepare('SELECT tool, SUM(ok) AS good, COUNT(*) AS total FROM events GROUP BY tool')
      .all();
    for (const row of rateRows) {
      successRate[row.tool] = row.total ? Math.round((row.good / row.total) * 100) / 100 : null;
    }
    const recent = db
      .prepare('SELECT tool, ok, created_at FROM events ORDER BY id DESC LIMIT 20')
      .all()
      .map((row) => ({ tool: row.tool, ok: Boolean(row.ok), time: row.created_at }));

    res.json({
      totalEvents: db.prepare('SELECT COUNT(*) AS n FROM events').get().n,
      last7Days: countsSince(since(7)),
      last30Days: countsSince(since(30)),
      successRate,
      recent,
    });
  });

  router.get('/settings', adminOnly, (req, res) => {
    const brand = readBrand();
    const settings = readSettings(db);
    res.json({
      brand: { name: brand.name, tagline: brand.tagline },
      port,
      dbPath,
      toolsCount: db.prepare('SELECT COUNT(*) AS n FROM tools').get().n,
      ads: settings,
    });
  });

  // Ads and premium settings. Every field is optional — only the ones
  // sent are changed. Limits must be whole numbers between 0 and 10000;
  // a limit of 0 switches the server-side tools off for that tier.
  router.post('/settings', adminOnly, (req, res) => {
    const body = req.body ?? {};
    const changes = {};
    const setBool = (key, field) => {
      if (body[field] === undefined) return null;
      if (typeof body[field] !== 'boolean') return `${field} must be true or false`;
      changes[key] = body[field] ? '1' : '0';
      return null;
    };
    const setLimit = (key, field) => {
      if (body[field] === undefined) return null;
      const value = Number(body[field]);
      if (!Number.isInteger(value) || value < 0 || value > 10000) {
        return `${field} must be a whole number between 0 and 10000`;
      }
      changes[key] = String(value);
      return null;
    };
    const error =
      setBool('ads_enabled', 'adsEnabled') ||
      setBool('premium_enabled', 'premiumEnabled') ||
      setLimit('free_daily_limit', 'freeDailyLimit') ||
      setLimit('premium_daily_limit', 'premiumDailyLimit');
    if (error) return res.status(400).json({ error });
    if (Object.keys(changes).length === 0) {
      return res.status(400).json({ error: 'Nothing to update' });
    }
    const upsert = db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ' +
        'ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    for (const [key, value] of Object.entries(changes)) upsert.run(key, value);
    res.json({ ads: readSettings(db) });
  });

  router.post('/password', adminOnly, async (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      return res.status(400).json({ error: 'Current and new password are required' });
    }
    const admin = db.prepare('SELECT id, password_hash FROM admin LIMIT 1').get();
    if (!admin || !(await bcrypt.compare(currentPassword, admin.password_hash))) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }
    if (newPassword.length < 10) {
      return res.status(400).json({ error: 'New password must be at least 10 characters' });
    }
    db.prepare('UPDATE admin SET password_hash = ? WHERE id = ?').run(
      await hashPassword(newPassword),
      admin.id,
    );
    // A changed password signs everyone out, including this browser.
    db.prepare('DELETE FROM sessions').run();
    res.json({ ok: true });
  });

  return router;
}
