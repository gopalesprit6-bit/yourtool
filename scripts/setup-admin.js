#!/usr/bin/env node
// Creates (or updates) the admin user from .env. Run once after install:
//
//   cp config/.env.example .env   # then fill in ADMIN_PASSWORD
//   node scripts/setup-admin.js
//
// PDFKARO_ENV_PATH and PDFKARO_DB_PATH only exist so tests can point the
// script at temporary files; normal use never sets them.
import path from 'node:path';
import { defaultDbPath, openDatabase } from '../server/db.js';
import { hashPassword } from '../server/auth.js';
import { loadEnv } from '../server/env.js';
import { projectRoot } from '../server/paths.js';

const envPath = process.env.PDFKARO_ENV_PATH || path.join(projectRoot, '.env');
const dbPath = process.env.PDFKARO_DB_PATH || defaultDbPath;
loadEnv(envPath);

const username = process.env.ADMIN_USER || 'admin';
const password = process.env.ADMIN_PASSWORD;
if (!password) {
  console.error(
    'ADMIN_PASSWORD is not set. Copy config/.env.example to .env, set a strong ADMIN_PASSWORD, and run this again.',
  );
  process.exit(1);
}
if (!process.env.SESSION_SECRET) {
  console.error(
    'Warning: SESSION_SECRET is not set in .env. Sessions still work, but set a long random secret before going live.',
  );
}

const db = openDatabase(dbPath);
db.prepare(
  `INSERT INTO admin (username, password_hash) VALUES (?, ?)
   ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash`,
).run(username, await hashPassword(password));
db.close();
console.log(`Admin user '${username}' ready.`);
