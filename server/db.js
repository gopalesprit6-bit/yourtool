import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { projectRoot } from './paths.js';
import { readBrand } from './brand.js';
import { TOOLS } from './tools.js';

export const defaultDbPath = path.join(projectRoot, 'data', 'yourtool.db');

// Runs fn() inside a transaction: either every write lands, or none
// does. node:sqlite has no .transaction() helper (unlike
// better-sqlite3), so BEGIN/COMMIT/ROLLBACK are done by hand.
// BEGIN IMMEDIATE takes the write lock up front, so a second writer
// waits instead of failing halfway through.
export function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Already rolled back — nothing to do.
    }
    throw err;
  }
}

// Opens the database (creating it and the data/ folder on first run),
// makes sure the tables exist, and seeds the tools table.
export function openDatabase(dbPath = defaultDbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  // WAL mode lets a reader and a writer use the database at the same
  // time, and busy_timeout makes a colliding write wait a little
  // instead of failing straight away with SQLITE_BUSY. The database
  // is written from several places (signups, usage pings, conversion
  // results), so the default rollback-journal mode could 500 a
  // request when two writes landed together.
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin (
      id INTEGER PRIMARY KEY,
      username TEXT UNIQUE,
      password_hash TEXT
    );
    CREATE TABLE IF NOT EXISTS tools (
      slug TEXT PRIMARY KEY,
      name TEXT,
      enabled INTEGER
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY,
      tool TEXT,
      ok INTEGER,
      created_at TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT,
      expires_at TEXT
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
    CREATE TABLE IF NOT EXISTS daily_usage (
      day TEXT,
      ip_hash TEXT,
      tool TEXT,
      count INTEGER,
      PRIMARY KEY (day, ip_hash, tool)
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      name TEXT,
      email TEXT UNIQUE,
      password_hash TEXT,
      auth_provider TEXT,
      google_id TEXT UNIQUE,
      plan TEXT,
      plan_started_at TEXT,
      plan_expires_at TEXT,
      last_active_at TEXT,
      created_at TEXT
    );
    CREATE TABLE IF NOT EXISTS tool_usage (
      day TEXT,
      scope TEXT,
      scope_id TEXT,
      tool TEXT,
      count INTEGER,
      PRIMARY KEY (day, scope, scope_id, tool)
    );
    CREATE TABLE IF NOT EXISTS ai_usage (
      day TEXT,
      key TEXT,
      count INTEGER,
      PRIMARY KEY (day, key)
    );
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY,
      user_id INTEGER,
      razorpay_order_id TEXT UNIQUE,
      plan TEXT,
      amount_paise INTEGER,
      status TEXT,
      created_at TEXT
    );
    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY,
      user_id INTEGER,
      token_hash TEXT UNIQUE,
      expires_at TEXT,
      used_at TEXT,
      created_at TEXT
    );
  `);

  // Sessions created before Phase 3 have no user_id column. Add it so
  // one sessions table serves both the admin (user_id NULL) and signed-in
  // users — a user session must never pass the admin check, and vice
  // versa. The try/catch is the migration: it fails quietly on a
  // database that already has the column.
  try {
    db.exec('ALTER TABLE sessions ADD COLUMN user_id INTEGER');
  } catch {
    // Column already exists.
  }

  // Same idea for the users table: last-active tracking was added
  // after the table was first created. A database made in between
  // gets the column here instead of failing on INSERT. The terms
  // column records when the user accepted the Terms and Privacy
  // Policy at signup (the checkbox on the signup page).
  for (const column of [
    'ALTER TABLE users ADD COLUMN last_active_at TEXT',
    'ALTER TABLE users ADD COLUMN terms_accepted_at TEXT',
  ]) {
    try {
      db.exec(column);
    } catch {
      // Column already exists.
    }
  }

  // Orders need the Razorpay payment id (for refunds and for the
  // webhook to match a payment back to its order), plus when the row
  // last changed and whether it was refunded. Same try/catch
  // migration pattern as above.
  for (const column of [
    'ALTER TABLE orders ADD COLUMN razorpay_payment_id TEXT',
    'ALTER TABLE orders ADD COLUMN updated_at TEXT',
    'ALTER TABLE orders ADD COLUMN refund_status TEXT',
  ]) {
    try {
      db.exec(column);
    } catch {
      // Column already exists.
    }
  }

  // Phone numbers were collected at signup in Phase 3 and removed in
  // Phase 4 (the user asked for it). Drop the column from databases
  // that still have it; a database without it just skips this.
  try {
    db.exec('ALTER TABLE users DROP COLUMN phone');
  } catch {
    // No phone column to drop.
  }

  const seed = db.prepare('INSERT OR IGNORE INTO tools (slug, name, enabled) VALUES (?, ?, 1)');
  for (const tool of TOOLS) seed.run(tool.slug, tool.name);
  // Ads and premium defaults. Ads are off until an admin turns them on.
  // The daily limits cap tool use per day: anonymous visitors get the
  // anon limit, signed-up free users get the free limit, and Premium
  // users get the premium limit. The limits are per tool, per day.
  const seedSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  seedSetting.run('ads_enabled', '0');
  // AdSense + generic ad-network settings. Everything is off and
  // empty until an admin fills it in — the publisher id and slot
  // ids are public by design (they appear in page source anyway).
  seedSetting.run('adsense_enabled', '0');
  seedSetting.run('adsense_publisher_id', '');
  seedSetting.run('adsense_auto_ads', '0');
  seedSetting.run('adsense_slot_home', '');
  seedSetting.run('adsense_slot_tool', '');
  seedSetting.run('adsense_slot_convert', '');
  // Custom ad code (any ad network's snippet): head goes in the
  // page <head>, body where the ad should render.
  seedSetting.run('custom_ad_code_head', '');
  seedSetting.run('custom_ad_code_body', '');
  // "Advertise With Us" sales page. NOTE: ads_sales_enabled is a
  // different key from ads_enabled on purpose — ads_enabled already
  // means "show ad slots on tool pages" (limits.js, admin portal),
  // while this one gates only the footer "Advertise" link and the
  // /advertise page itself. Contact email, UPI id and weekly rates
  // all ship empty — no personal details or prices are seeded.
  seedSetting.run('ads_sales_enabled', '0');
  seedSetting.run('ads_contact_email', '');
  seedSetting.run('ads_upi_id', '');
  seedSetting.run('ads_rate_home_week', '');
  seedSetting.run('ads_rate_tool_week', '');
  seedSetting.run('ads_rate_panel_week', '');
  seedSetting.run('premium_enabled', '0');
  seedSetting.run('premium_daily_limit', '100');

  // Business details and Premium prices — the single source of truth
  // at runtime is this `settings` table, NOT config/brand.json.
  // brand.json holds only the SHIPPED DEFAULTS: on first run these
  // keys are seeded from it (INSERT OR IGNORE, so a database that
  // already has a value — because the admin changed it, or because
  // it was seeded before — is never overwritten). After that, the
  // admin portal edits these keys in the database only and never
  // touches the file, so a later file sync or redeploy can never
  // clobber an admin edit. The Rs 99 / Rs 799 below are the shipped
  // defaults, and this seed is the only place that writes them into
  // the database — every reader (Razorpay orders, /api/site, the
  // legal pages, the AI chatbot) reads them from here. Readers do
  // carry the same two numbers as a fallback for a database row
  // that is missing or corrupt (limits.js, knowledge.js, seo.js),
  // but that fallback only ever fires when the table has no value;
  // it never overrides a value the admin set.
  const shippedBrand = readBrand();
  seedSetting.run('support_email', shippedBrand.supportEmail || '');
  seedSetting.run('business_address', shippedBrand.address || '');
  seedSetting.run('premium_monthly_rupees', '99');
  seedSetting.run('premium_yearly_rupees', '799');

  // Phase 2 stored the anonymous limit under free_daily_limit (there
  // were no accounts then). If this database predates the three-tier
  // limits, carry the old value over as the anonymous limit and give
  // signed-up free users the new default of 15. This must run before
  // the seeds below, or the check would never fire.
  const hasAnon = db.prepare("SELECT 1 FROM settings WHERE key = 'anon_daily_limit'").get();
  if (!hasAnon) {
    const old = db.prepare("SELECT value FROM settings WHERE key = 'free_daily_limit'").get();
    seedSetting.run('anon_daily_limit', old ? old.value : '5');
    db.prepare("UPDATE settings SET value = '15' WHERE key = 'free_daily_limit'").run();
  }
  seedSetting.run('anon_daily_limit', '5');
  seedSetting.run('free_daily_limit', '15');
  return db;
}
