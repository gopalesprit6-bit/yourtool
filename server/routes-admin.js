import { Router } from 'express';
import bcrypt from 'bcryptjs';
import {
  SESSION_COOKIE,
  clearSessionCookieOptions,
  createLoginGuard,
  createSession,
  deleteSession,
  hashPassword,
  passwordTooLong,
  readSessionCookie,
  requireAdmin,
  sessionCookieOptions,
  verifyAdminPassword,
} from './auth.js';
import { readBrand } from './brand.js';
import { readSettings } from './limits.js';
import { TOOLS } from './tools.js';
import {
  findUserById,
  hashUserPassword,
  isValidEmail,
  setPlan,
  userAdminRow,
} from './users.js';
import { isMailConfigured, sendMailToUsers } from './mail.js';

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
    // Clear with the same flags the cookie was set with, or the
    // browser keeps the old cookie (a Secure/HttpOnly cookie is not
    // cleared by a plain clearCookie).
    res.clearCookie(SESSION_COOKIE, clearSessionCookieOptions());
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
      usersCount: db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
      mailConfigured: isMailConfigured(),
      ads: settings,
      // Business details and Premium prices, from the settings
      // table — the live source of truth (see the seed comment in
      // server/db.js). The admin form in public/js/admin.js edits
      // these; a price change applies to new purchases only.
      supportEmail: settings.supportEmail,
      businessAddress: settings.businessAddress,
      premiumMonthlyRupees: settings.premiumMonthlyRupees,
      premiumYearlyRupees: settings.premiumYearlyRupees,
    });
  });

  // --- Users: every registered email, in one place.
  // Admin-only, always. These addresses never appear on a public page,
  // never in the repo, and never in logs — they are for
  // website-related messages to users only.

  router.get('/users', adminOnly, (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const rows = search
      ? db
          .prepare(
            'SELECT * FROM users WHERE name LIKE ? OR email LIKE ? ORDER BY created_at DESC',
          )
          .all(`%${search}%`, `%${search}%`)
      : db.prepare('SELECT * FROM users ORDER BY created_at DESC').all();
    res.json({ users: rows.map(userAdminRow) });
  });

  // CSV download: name, email — the list Gopal mails from his
  // own Gmail. A plain download, so the admin's own cookie sends the
  // request; the filename carries the date.
  router.get('/users/export', adminOnly, (req, res) => {
    const rows = db.prepare('SELECT * FROM users ORDER BY created_at DESC').all();
    const escape = (value) => {
      const text = value === null || value === undefined ? '' : String(value);
      return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
    };
    const lines = ['name,email,signup_method,plan,plan_expires_at,signup_date'];
    for (const user of rows) {
      const row = userAdminRow(user);
      lines.push(
        [
          escape(row.name),
          escape(row.email),
          escape(row.method),
          escape(row.plan),
          escape(row.planExpiresAt || ''),
          escape(row.createdAt),
        ].join(','),
      );
    }
    const day = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="yourtool-users-${day}.csv"`);
    res.send(lines.join('\n') + '\n');
  });

  // Change a user's plan. Premium needs a number of days (the plan
  // runs that long from today); 'free' clears the plan and its expiry.
  router.post('/users/:id/plan', adminOnly, (req, res) => {
    const user = findUserById(db, Number(req.params.id));
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const { plan, days } = req.body ?? {};
    if (plan === 'premium') {
      const n = Number(days);
      if (!Number.isInteger(n) || n < 1 || n > 3650) {
        return res.status(400).json({ error: '"days" must be a whole number from 1 to 3650.' });
      }
      const expires = new Date(Date.now() + n * 24 * 60 * 60 * 1000).toISOString();
      setPlan(db, user.id, 'premium', expires);
    } else if (plan === 'free') {
      setPlan(db, user.id, 'free');
    } else {
      return res.status(400).json({ error: 'Plan must be "free" or "premium".' });
    }
    res.json({ ok: true, user: userAdminRow(findUserById(db, user.id)) });
  });

  // Sets a new password for a user (for example when they forgot
  // theirs — there is no reset email yet). Signs that user out
  // everywhere, so an old session cannot keep working.
  router.post('/users/:id/reset-password', adminOnly, async (req, res) => {
    const user = findUserById(db, Number(req.params.id));
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const { newPassword } = req.body ?? {};
    if (typeof newPassword !== 'string' || newPassword.length < 12) {
      return res.status(400).json({ error: 'New password must be at least 12 characters.' });
    }
    if (passwordTooLong(newPassword)) {
      return res.status(400).json({ error: 'New password must be 72 bytes or less.' });
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      await hashUserPassword(newPassword),
      user.id,
    );
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    res.json({ ok: true });
  });

  // --- Email users ---

  // Sends one email to every registered user (all addresses in BCC).
  // Only works when SMTP is configured in .env; otherwise it says so
  // and the admin uses the CSV export instead. One send a minute at
  // most, so a double-click cannot mail everyone twice.
  let lastEmailAt = 0;
  router.post('/email', adminOnly, async (req, res) => {
    const { subject, message } = req.body ?? {};
    if (typeof subject !== 'string' || !subject.trim() || subject.length > 200) {
      return res.status(400).json({ error: 'Subject is required (up to 200 characters).' });
    }
    if (typeof message !== 'string' || !message.trim() || message.length > 5000) {
      return res.status(400).json({ error: 'Message is required (up to 5000 characters).' });
    }
    if (!isMailConfigured()) {
      return res.status(503).json({
        error:
          'Email sending is not set up yet. Download the CSV export and mail users from your own Gmail instead.',
        configured: false,
      });
    }
    if (Date.now() - lastEmailAt < 60 * 1000) {
      return res.status(429).json({ error: 'Wait a minute before sending another email.' });
    }
    try {
      const result = await sendMailToUsers(db, { subject: subject.trim(), message: message.trim() });
      lastEmailAt = Date.now();
      res.json({ ok: true, recipients: result.recipients });
    } catch (err) {
      console.error('Admin email failed:', err.code || err.message);
      if (err.code === 'NOT_CONFIGURED') {
        return res.status(503).json({ error: 'Email sending is not set up yet.', configured: false });
      }
      res.status(502).json({ error: 'The email could not be sent. Check the SMTP settings.' });
    }
  });

  // Ads and premium settings. Every field is optional — only the ones
  // sent are changed. Limits must be whole numbers between 0 and 10000;
  // a limit of 0 switches the tools off for that tier.
  //
  // Business & pricing fields (same rule — only sent fields change):
  // supportEmail must be a valid email (max 254 characters);
  // businessAddress is a string of up to 500 characters and may be
  // empty; premiumMonthlyRupees / premiumYearlyRupees must be whole
  // rupees from 1 to 100000. A price change applies to new purchases
  // only — an existing Premium plan stores no amount (see users.js:
  // only plan + expiry), so it is never re-priced.
  //
  // AdSense fields: adsenseEnabled / adsenseAutoAds are booleans;
  // adsensePublisherId must look like ca-pub-1234567890123456 (or
  // empty to clear); the three slot ids are digits only (or empty);
  // customAdCodeHead / customAdCodeBody are text up to 20000
  // characters (or empty to clear).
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
    const setEmail = (key, field) => {
      if (body[field] === undefined) return null;
      if (typeof body[field] !== 'string' || !isValidEmail(body[field])) {
        return `${field} must be a valid email address (up to 254 characters)`;
      }
      changes[key] = body[field].trim();
      return null;
    };
    const setAddress = (key, field) => {
      if (body[field] === undefined) return null;
      if (typeof body[field] !== 'string' || body[field].length > 500) {
        return `${field} must be text of up to 500 characters`;
      }
      changes[key] = body[field];
      return null;
    };
    const setPrice = (key, field) => {
      if (body[field] === undefined) return null;
      if (typeof body[field] === 'boolean') {
        return `${field} must be a whole number of rupees from 1 to 100000`;
      }
      const value = Number(body[field]);
      if (!Number.isInteger(value) || value < 1 || value > 100000) {
        return `${field} must be a whole number of rupees from 1 to 100000`;
      }
      changes[key] = String(value);
      return null;
    };
    // AdSense + generic ad-network settings (same rule — only sent
    // fields change). An empty string is a valid value: it clears
    // the field. The publisher id looks like ca-pub- followed by
    // digits; slot ids are digits only; custom ad code is any text
    // up to 20000 characters (a full ad-network snippet).
    const setPublisherId = (key, field) => {
      if (body[field] === undefined) return null;
      if (typeof body[field] !== 'string' || (body[field] !== '' && !/^ca-pub-\d+$/.test(body[field]))) {
        return `${field} must look like ca-pub-1234567890123456 or be empty`;
      }
      changes[key] = body[field];
      return null;
    };
    const setSlot = (key, field) => {
      if (body[field] === undefined) return null;
      if (typeof body[field] !== 'string' || (body[field] !== '' && !/^\d+$/.test(body[field]))) {
        return `${field} must be digits only or empty`;
      }
      changes[key] = body[field];
      return null;
    };
    const setAdCode = (key, field) => {
      if (body[field] === undefined) return null;
      if (typeof body[field] !== 'string' || body[field].length > 20000) {
        return `${field} must be text of up to 20000 characters`;
      }
      changes[key] = body[field];
      return null;
    };
    // "Advertise With Us" sales settings (same rule — only sent
    // fields change). The contact email is '' (clears it, falling
    // back to the support email at read time) or a valid email;
    // setEmail cannot be used here because it rejects empty. A UPI
    // id is '' (clears it) or looks like name@bank; a weekly rate
    // is '' ("contact for pricing") or digits only (whole rupees) —
    // setPrice is not used here, it rejects empty and requires >= 1.
    const setContactEmail = (key, field) => {
      if (body[field] === undefined) return null;
      if (typeof body[field] !== 'string' || (body[field] !== '' && !isValidEmail(body[field]))) {
        return `${field} must be a valid email address (up to 254 characters) or empty`;
      }
      changes[key] = body[field].trim();
      return null;
    };
    const setUpiId = (key, field) => {
      if (body[field] === undefined) return null;
      if (typeof body[field] !== 'string' || (body[field] !== '' && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(body[field]))) {
        return `${field} must look like name@bank or be empty`;
      }
      changes[key] = body[field];
      return null;
    };
    const setRate = (key, field) => {
      if (body[field] === undefined) return null;
      if (typeof body[field] !== 'string' || (body[field] !== '' && !/^\d+$/.test(body[field]))) {
        return `${field} must be whole rupees (digits only) or empty`;
      }
      changes[key] = body[field];
      return null;
    };
    const error =
      setBool('ads_enabled', 'adsEnabled') ||
      setBool('premium_enabled', 'premiumEnabled') ||
      setLimit('anon_daily_limit', 'anonDailyLimit') ||
      setLimit('free_daily_limit', 'freeDailyLimit') ||
      setLimit('premium_daily_limit', 'premiumDailyLimit') ||
      setEmail('support_email', 'supportEmail') ||
      setAddress('business_address', 'businessAddress') ||
      setPrice('premium_monthly_rupees', 'premiumMonthlyRupees') ||
      setPrice('premium_yearly_rupees', 'premiumYearlyRupees') ||
      setBool('adsense_enabled', 'adsenseEnabled') ||
      setPublisherId('adsense_publisher_id', 'adsensePublisherId') ||
      setBool('adsense_auto_ads', 'adsenseAutoAds') ||
      setSlot('adsense_slot_home', 'adsenseSlotHome') ||
      setSlot('adsense_slot_tool', 'adsenseSlotTool') ||
      setSlot('adsense_slot_convert', 'adsenseSlotConvert') ||
      setAdCode('custom_ad_code_head', 'customAdCodeHead') ||
      setAdCode('custom_ad_code_body', 'customAdCodeBody') ||
      setBool('ads_sales_enabled', 'adsSalesEnabled') ||
      setContactEmail('ads_contact_email', 'adsContactEmail') ||
      setUpiId('ads_upi_id', 'adsUpiId') ||
      setRate('ads_rate_home_week', 'adsRateHomeWeek') ||
      setRate('ads_rate_tool_week', 'adsRateToolWeek') ||
      setRate('ads_rate_panel_week', 'adsRatePanelWeek');
    if (error) return res.status(400).json({ error });
    if (Object.keys(changes).length === 0) {
      return res.status(400).json({ error: 'Nothing to update' });
    }
    const upsert = db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ' +
        'ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    for (const [key, value] of Object.entries(changes)) upsert.run(key, value);
    const settings = readSettings(db);
    res.json({
      ads: settings,
      supportEmail: settings.supportEmail,
      businessAddress: settings.businessAddress,
      premiumMonthlyRupees: settings.premiumMonthlyRupees,
      premiumYearlyRupees: settings.premiumYearlyRupees,
    });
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
    if (newPassword.length < 12) {
      return res.status(400).json({ error: 'New password must be at least 12 characters' });
    }
    if (passwordTooLong(newPassword)) {
      return res.status(400).json({ error: 'New password must be 72 bytes or less' });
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
