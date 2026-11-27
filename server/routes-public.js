import { Router } from 'express';
import { readBrand } from './brand.js';
import { TOOL_SLUGS } from './tools.js';
import { readSettings } from './limits.js';

// Public API — no login needed. The server never receives file uploads;
// POST /api/events only records that a tool was used in the browser.
export function publicRouter(db) {
  const router = Router();

  router.get('/site', (req, res) => {
    const brand = readBrand();
    const settings = readSettings(db);
    res.json({ name: brand.name, tagline: brand.tagline, adsEnabled: settings.adsEnabled });
  });

  router.get('/tools', (req, res) => {
    const rows = db.prepare('SELECT slug, name, enabled FROM tools ORDER BY rowid').all();
    res.json(rows.map((row) => ({ slug: row.slug, name: row.name, enabled: Boolean(row.enabled) })));
  });

  router.post('/events', (req, res) => {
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
