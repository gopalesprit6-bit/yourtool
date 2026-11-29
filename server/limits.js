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
  // Whole-rupee prices: a stored value that is not a positive whole
  // number (missing, or written by hand) falls back to the shipped
  // defaults, so a bad row can never sell Premium for Rs 0.
  const rupees = (key, fallback) => {
    const value = Number(settings[key]);
    return Number.isInteger(value) && value > 0 ? value : fallback;
  };
  // A stored value that is not a string (a row written by hand, or
  // a corrupt value) falls back to '' instead of crashing the reader.
  const text = (key) => (typeof settings[key] === 'string' ? settings[key] : '');
  return {
    adsEnabled: settings.ads_enabled === '1',
    // AdSense + generic ad-network settings. The publisher id and
    // slot ids are public by design — they appear in page source
    // anyway — so /api/site returns them as-is.
    adsenseEnabled: settings.adsense_enabled === '1',
    adsensePublisherId: text('adsense_publisher_id'),
    adsenseAutoAds: settings.adsense_auto_ads === '1',
    adsenseSlotHome: text('adsense_slot_home'),
    adsenseSlotTool: text('adsense_slot_tool'),
    adsenseSlotConvert: text('adsense_slot_convert'),
    customAdCodeHead: text('custom_ad_code_head'),
    customAdCodeBody: text('custom_ad_code_body'),
    premiumEnabled: settings.premium_enabled === '1',
    anonDailyLimit: Number(settings.anon_daily_limit) || 5,
    freeDailyLimit: Number(settings.free_daily_limit) || 15,
    premiumDailyLimit: Number(settings.premium_daily_limit) || 100,
    // Live business details and Premium prices. These are the single
    // source of truth at runtime — config/brand.json only supplies
    // the shipped defaults that db.js seeds into these keys on first
    // run (see the seed comment there). Admin edits land here, in
    // the database, and never touch the file.
    supportEmail: settings.support_email ?? '',
    businessAddress: settings.business_address ?? '',
    premiumMonthlyRupees: rupees('premium_monthly_rupees', 99),
    premiumYearlyRupees: rupees('premium_yearly_rupees', 799),
  };
}
