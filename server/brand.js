import fs from 'node:fs';
import path from 'node:path';
import { projectRoot } from './paths.js';

// Brand details live in config/brand.json (written by the frontend build)
// and are read from there everywhere — never hardcoded in server code.
// Read fresh on every call: the file is tiny, and this picks up edits
// without a restart.
export function readBrand() {
  try {
    const brand = JSON.parse(
      fs.readFileSync(path.join(projectRoot, 'config', 'brand.json'), 'utf8'),
    );
    return {
      name: brand.name ?? '',
      tagline: brand.tagline ?? '',
      description: brand.description ?? '',
    };
  } catch {
    return { name: '', tagline: '', description: '' };
  }
}
