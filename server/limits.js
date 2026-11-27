import crypto from 'node:crypto';

// Daily usage limits for the server-side tools (PDF to Word, OCR).
// The browser-side tools need no limit — they never touch the server —
// but a conversion costs real CPU time, so each visitor gets a daily
// allowance: the free limit normally, the premium limit when premium
// mode is switched on. Counts are keyed by a hash of the IP and the
// date, so no raw IP address is ever stored.

export const SERVER_TOOLS = ['pdf-to-word', 'ocr'];

export function readSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const settings = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  return {
    adsEnabled: settings.ads_enabled === '1',
    premiumEnabled: settings.premium_enabled === '1',
    freeDailyLimit: Number(settings.free_daily_limit) || 5,
    premiumDailyLimit: Number(settings.premium_daily_limit) || 100,
  };
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function hashIp(ip) {
  return crypto.createHash('sha256').update(String(ip || '')).digest('hex');
}

// How many conversions this visitor has left today for one tool.
// Read-only: checking never consumes the allowance.
export function dailyRemaining(db, ip, tool) {
  const settings = readSettings(db);
  const limit = settings.premiumEnabled ? settings.premiumDailyLimit : settings.freeDailyLimit;
  const row = db
    .prepare('SELECT count FROM daily_usage WHERE day = ? AND ip_hash = ? AND tool = ?')
    .get(today(), hashIp(ip), tool);
  const used = row ? row.count : 0;
  return { allowed: used < limit, remaining: Math.max(0, limit - used), limit };
}

// Records one successful conversion. Call this only after the work
// is done — a failed request must not eat into the daily allowance.
export function recordDailyUse(db, ip, tool) {
  db.prepare(
    'INSERT INTO daily_usage (day, ip_hash, tool, count) VALUES (?, ?, ?, 1) ' +
      'ON CONFLICT(day, ip_hash, tool) DO UPDATE SET count = count + 1',
  ).run(today(), hashIp(ip), tool);
}
