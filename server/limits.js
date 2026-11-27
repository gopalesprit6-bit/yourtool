import crypto from 'node:crypto';

// Daily usage limits, three tiers:
//   anonymous (no account)  — anon_daily_limit   (default 5)
//   signed-up free          — free_daily_limit   (default 15)
//   Premium                 — premium_daily_limit (default 100)
// Limits are per tool, per day, and the day ends at midnight IST.
// Counts are keyed by a hash of the IP (anonymous) or the user id
// (signed in), so no raw IP address is ever stored.

// The calendar day in India — the day the limits reset at midnight.
export function todayIst() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

export function hashIp(ip) {
  return crypto.createHash('sha256').update(String(ip || '')).digest('hex');
}

export function readSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const settings = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  return {
    adsEnabled: settings.ads_enabled === '1',
    premiumEnabled: settings.premium_enabled === '1',
    anonDailyLimit: Number(settings.anon_daily_limit) || 5,
    freeDailyLimit: Number(settings.free_daily_limit) || 15,
    premiumDailyLimit: Number(settings.premium_daily_limit) || 100,
  };
}
