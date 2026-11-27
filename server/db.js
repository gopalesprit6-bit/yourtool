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
  `);
  const seed = db.prepare('INSERT OR IGNORE INTO tools (slug, name, enabled) VALUES (?, ?, 1)');
  for (const tool of TOOLS) seed.run(tool.slug, tool.name);
  return db;
}
