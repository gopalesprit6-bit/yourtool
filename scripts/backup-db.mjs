#!/usr/bin/env node
// Backs up the live database (users, plans, orders, admin settings)
// to data/backups/yourtool-YYYY-MM-DD.db. Safe to run while the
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
//   copy data/backups/yourtool-YYYY-MM-DD.db data/restore-test.db
//   node -e "const {DatabaseSync}=require('node:sqlite'); const db=new DatabaseSync('data/restore-test.db'); console.log(db.prepare('SELECT count(*) AS users FROM users').get());"
//
// To restore for real: stop the server, copy the newest backup over
// data/yourtool.db, start the server again.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { defaultDbPath } from '../server/db.js';
import { projectRoot } from '../server/paths.js';

const KEEP_DAYS = 7;
const dbPath = process.env.YOURTOOL_DB_PATH || defaultDbPath;
const backupDir = process.env.YOURTOOL_BACKUP_DIR || path.join(projectRoot, 'data', 'backups');

if (!fs.existsSync(dbPath)) {
  console.error(`Database not found at ${dbPath} — nothing to back up.`);
  process.exit(1);
}
fs.mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().slice(0, 10);
const backupPath = path.join(backupDir, `yourtool-${stamp}.db`);

// VACUUM INTO refuses to overwrite, so a second run on the same day
// used to fail on the existing file. Write to a temp name and rename
// over the day's file instead — the rename is atomic on one
// filesystem, so a reader never sees a half-written backup.
const tmpPath = path.join(backupDir, `.yourtool-${stamp}.db.tmp-${process.pid}`);
// A previous run killed mid-backup leaves its temp file behind;
// clear those before starting so they never pile up.
for (const name of fs.readdirSync(backupDir)) {
  if (/^\.yourtool-\d{4}-\d{2}-\d{2}\.db\.tmp-\d+$/.test(name)) {
    fs.unlinkSync(path.join(backupDir, name));
  }
}

// VACUUM INTO writes a fresh, consistent copy. The path goes into
// the SQL as a literal, so a quote in it is doubled first.
const db = new DatabaseSync(dbPath, { readOnly: true });
try {
  db.exec(`VACUUM INTO '${tmpPath.replace(/'/g, "''")}'`);
} finally {
  db.close();
}

// A backup nobody checked is only a hope: run integrity_check on
// the copy just written, and refuse to install it if it is not ok.
const checkDb = new DatabaseSync(tmpPath, { readOnly: true });
try {
  const row = checkDb.prepare('PRAGMA integrity_check').get();
  if (!row || row.integrity_check !== 'ok') {
    fs.unlinkSync(tmpPath);
    console.error(`Backup failed integrity_check: ${row?.integrity_check ?? 'no result'}`);
    process.exit(1);
  }
} finally {
  checkDb.close();
}
fs.renameSync(tmpPath, backupPath);
console.log(`Backed up ${dbPath} -> ${backupPath}`);

// Keep the last 7 daily backups; older ones are deleted.
const kept = fs
  .readdirSync(backupDir)
  .filter((name) => /^yourtool-\d{4}-\d{2}-\d{2}\.db$/.test(name))
  .sort();
for (const name of kept.slice(0, Math.max(0, kept.length - KEEP_DAYS))) {
  fs.unlinkSync(path.join(backupDir, name));
  console.log(`Removed old backup ${name}`);
}
