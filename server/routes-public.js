import { Router } from 'express';
import { readBrand } from './brand.js';
import { TOOL_SLUGS } from './tools.js';
import { readSettings } from './limits.js';
import { getPlans } from './users.js';

// Public API — no login needed. The server never receives file uploads;
// POST /api/events only records that a tool was used in the browser.
export function publicRouter(db, { jobQueue } = {}) {
  const router = Router();

  // Old anonymous usage pings pile up forever — the admin stats only
  // ever look at the last 30 days. Prune anything older than 90 days
  // whenever the server starts, so the table stays small.
  db.prepare("DELETE FROM events WHERE created_at < datetime('now', '-90 days')").run();
  // And keep the endpoint itself from being hammered: 60 pings an
  // hour per IP is far more than any real visitor sends.
  const eventHits = new Map();
  const eventLimiter = (req, res, next) => {
    const now = Date.now();
    const recent = (eventHits.get(req.ip) || []).filter((time) => time > now - 60 * 60 * 1000);
    if (recent.length >= 60) {
      return res.status(429).json({ error: 'Too many requests. Try again later.' });
    }
    recent.push(now);
    eventHits.set(req.ip, recent);
    next();
  };

  // Health, for the admin dashboard and for any monitor (uptime
  // checker, load balancer) to ask whether the server is alive and
  // how busy it is. Nothing sensitive in here — just counts.
  router.get('/health', (req, res) => {
    res.json({
      ok: true,
      uptimeSeconds: Math.floor(process.uptime()),
      startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
      queue: jobQueue
        ? jobQueue.status()
        : { active: 0, queued: 0, maxConcurrent: 0, maxQueue: 0, completed: 0, timedOut: 0, rejectedBusy: 0 },
    });
  });

  router.get('/site', (req, res) => {
    const brand = readBrand();
    const settings = readSettings(db);
    const plans = getPlans(db);
    res.json({
      name: brand.name,
      tagline: brand.tagline,
      // Legal details, from the settings table (the live source of
      // truth) — the client-side applyBrand in public/js/common.js
      // fills the {{SUPPORT_EMAIL}} / {{BUSINESS_ADDRESS}} lines
      // from these. `address` is the field name that code already
      // reads; businessAddress is the same value, spelled out.
      legalName: brand.legalName,
      supportEmail: settings.supportEmail,
      businessAddress: settings.businessAddress,
      address: settings.businessAddress,
      // Premium prices, from the same settings table — rupees and
      // paise, so public pages and the account page can render them
      // without hardcoding a price anywhere.
      premiumMonthlyRupees: settings.premiumMonthlyRupees,
      premiumYearlyRupees: settings.premiumYearlyRupees,
      premiumMonthlyPaise: plans.monthly.amountPaise,
      premiumYearlyPaise: plans.yearly.amountPaise,
      plans: [plans.monthly, plans.yearly],
      adsEnabled: settings.adsEnabled,
      // AdSense + custom ad code, from the settings table. The
      // publisher id and slot ids are public by design (they appear
      // in page source anyway); the custom code is served as-is so
      // pages can inject any ad network's snippet.
      adsense: {
        enabled: settings.adsenseEnabled,
        publisherId: settings.adsensePublisherId,
        autoAds: settings.adsenseAutoAds,
        slotHome: settings.adsenseSlotHome,
        slotTool: settings.adsenseSlotTool,
        slotConvert: settings.adsenseSlotConvert,
      },
      customAdCode: {
        head: settings.customAdCodeHead,
        body: settings.customAdCodeBody,
      },
      // "Advertise With Us" sales details, from the settings table.
      // The contact email falls back to the support email when the
      // admin leaves it empty (see limits.js); an empty rate means
      // "contact for pricing". This is separate from adsEnabled
      // above, which means "show ad slots on tool pages".
      adSales: {
        enabled: settings.adsSalesEnabled,
        contactEmail: settings.adsContactEmail,
        upiId: settings.adsUpiId,
        rateHomeWeek: settings.adsRateHomeWeek,
        rateToolWeek: settings.adsRateToolWeek,
        ratePanelWeek: settings.adsRatePanelWeek,
      },
      // So the login page can hide the Google button and the account
      // page can hide the upgrade buttons until they are set up.
      googleConfigured: Boolean(process.env.GOOGLE_CLIENT_ID),
      paymentsConfigured: Boolean(
        process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET,
      ),
    });
  });

  router.get('/tools', (req, res) => {
    const rows = db.prepare('SELECT slug, name, enabled FROM tools ORDER BY rowid').all();
    res.json(rows.map((row) => ({ slug: row.slug, name: row.name, enabled: Boolean(row.enabled) })));
  });

  router.post('/events', eventLimiter, (req, res) => {
    const { tool, ok } = req.body ?? {};
    if (typeof tool !== 'string' || !TOOL_SLUGS.has(tool)) {
      return res.status(400).json({ error: 'Unknown tool' });
    }
    if (typeof ok !== 'boolean') {
      return res.status(400).json({ error: '"ok" must be true or false' });
    }
    // Only tool and ok are read — anything else in the body is ignored.
    db.prepare('INSERT INTO events (tool, ok, created_at) VALUES (?, ?, ?)').run(
      tool,
      ok ? 1 : 0,
      new Date().toISOString(),
    );
    res.json({ ok: true });
  });

  return router;
}
