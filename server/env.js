import fs from 'node:fs';
import path from 'node:path';
import { projectRoot } from './paths.js';

// Reads KEY=value lines from a .env file and fills in any process.env
// entries that are not already set. Deliberately tiny — no dotenv
// dependency. A missing file is fine (production sets real variables).
export function loadEnv(envPath = path.join(projectRoot, '.env')) {
  let text;
  try {
    text = fs.readFileSync(envPath, 'utf8');
  } catch {
    return;
  }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}
