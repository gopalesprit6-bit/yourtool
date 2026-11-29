import fs from 'node:fs';
import path from 'node:path';
import { projectRoot } from './paths.js';

// Brand details live in config/brand.json (written by the frontend build)
// and are read from there everywhere — never hardcoded in server code.
// Read fresh on every call: the file is tiny, and this picks up edits
// without a restart.
//
// Single source of truth, read this before changing a business value:
// config/brand.json holds only the SHIPPED DEFAULTS (name, tagline,
// description, legalName, and the support email / address the site
// ships with). The LIVE values live in the database `settings` table
// (server/db.js seeds them from this file on first run, INSERT OR
// IGNORE, so an existing database is never overwritten). At runtime
// every reader uses the database only — see readSettings() in
// server/limits.js. Admin edits change the database only, never this
// file, so a later file sync can never clobber an admin edit.
// That is why supportEmail / address here may be stale on a running
// site: readSettings() is the truth, this file is just the default.
//
// legalName / supportEmail / address are the business details the
// legal pages print (contact page, footer, privacy policy). They may
// be empty until the owner fills them in — pages hide those lines
// when they are blank, instead of printing a placeholder.
export function readBrand() {
  try {
    const brand = JSON.parse(
      fs.readFileSync(path.join(projectRoot, 'config', 'brand.json'), 'utf8'),
    );
    return {
      name: brand.name ?? '',
      tagline: brand.tagline ?? '',
      description: brand.description ?? '',
      legalName: brand.legalName ?? '',
      supportEmail: brand.supportEmail ?? '',
      address: brand.address ?? '',
    };
  } catch {
    return { name: '', tagline: '', description: '', legalName: '', supportEmail: '', address: '' };
  }
}
