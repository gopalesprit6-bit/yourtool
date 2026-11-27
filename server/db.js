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
  `);
  const seed = db.prepare('INSERT OR IGNORE INTO tools (slug, name, enabled) VALUES (?, ?, 1)');
  for (const tool of TOOLS) seed.run(tool.slug, tool.name);
  // Ads and premium defaults. Ads are off until an admin turns them on;
  // the daily limits cap the server-side tools (PDF to Word, OCR) per
  // visitor, so one IP cannot run conversions all day.
  const seedSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  seedSetting.run('ads_enabled', '0');
  seedSetting.run('premium_enabled', '0');
  seedSetting.run('free_daily_limit', '5');
  seedSetting.run('premium_daily_limit', '100');
  return db;
}
