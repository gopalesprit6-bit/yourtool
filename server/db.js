import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { projectRoot } from './paths.js';
import { TOOLS } from './tools.js';

export const defaultDbPath = path.join(projectRoot, 'data', 'pdfkaro.db');

// Opens the database (creating it and the data/ folder on first run),
// makes sure the tables exist, and seeds the tools table.
export function openDatabase(dbPath = defaultDbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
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
  // gets the column here instead of failing on INSERT.
  for (const column of ['last_active_at TEXT']) {
    try {
      db.exec(`ALTER TABLE users ADD COLUMN ${column}`);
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
  seedSetting.run('premium_enabled', '0');
  seedSetting.run('premium_daily_limit', '100');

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
