#!/usr/bin/env node
// Backs up the live database (users, plans, orders, admin settings)
// to data/backups/pdfkaro-YYYY-MM-DD.db. Safe to run while the
// server is up: VACUUM INTO takes a consistent snapshot without
// stopping anything. Keeps the last 7 daily backups and deletes
// older ones.
//
//   node scripts/backup-db.mjs
//
// Run it daily — Task Scheduler on Windows, cron on Linux (see the
// README, "Backups"). A backup is only useful if the restore was
// tried once, so after the first run, test it:
//
//   copy data/backups/pdfkaro-YYYY-MM-DD.db data/restore-test.db
//   node -e "const {DatabaseSync}=require('node:sqlite'); const db=new DatabaseSync('data/restore-test.db'); console.log(db.prepare('SELECT count(*) AS users FROM users').get());"
//
// To restore for real: stop the server, copy the newest backup over
// data/pdfkaro.db, start the server again.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { defaultDbPath } from '../server/db.js';
import { projectRoot } from '../server/paths.js';

const KEEP_DAYS = 7;
const dbPath = process.env.PDFKARO_DB_PATH || defaultDbPath;
const backupDir = process.env.PDFKARO_BACKUP_DIR || path.join(projectRoot, 'data', 'backups');

if (!fs.existsSync(dbPath)) {
  console.error(`Database not found at ${dbPath} — nothing to back up.`);
  process.exit(1);
}
fs.mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().slice(0, 10);
const backupPath = path.join(backupDir, `pdfkaro-${stamp}.db`);

// VACUUM INTO writes a fresh, consistent copy. The path goes into
// the SQL as a literal, so a quote in it is doubled first.
const db = new DatabaseSync(dbPath, { readOnly: true });
try {
  db.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`);
} finally {
  db.close();
}
console.log(`Backed up ${dbPath} -> ${backupPath}`);

// Keep the last 7 daily backups; older ones are deleted.
const kept = fs
  .readdirSync(backupDir)
  .filter((name) => /^pdfkaro-\d{4}-\d{2}-\d{2}\.db$/.test(name))
  .sort();
for (const name of kept.slice(0, Math.max(0, kept.length - KEEP_DAYS))) {
  fs.unlinkSync(path.join(backupDir, name));
  console.log(`Removed old backup ${name}`);
}
