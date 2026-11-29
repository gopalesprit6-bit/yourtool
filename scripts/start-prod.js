// Production start: runs the server with NODE_ENV=production so the
// app trusts one proxy hop (see server.js) and behaves like it will on
// a host. Usage:
//
//   node scripts/start-prod.js
//
// All settings still come from the environment (.env or the host's own
// variables) — nothing is hardcoded here.

process.env.NODE_ENV = process.env.NODE_ENV || 'production';

// Resolve server.js next to this script, so the command works from
// any working directory — `node scripts/start-prod.js` from the
// project root is the usual case, but the PC shortcut may not be.
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const serverPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'server',
  'server.js',
);

const { spawn } = await import('node:child_process');
const server = spawn(process.execPath, [serverPath], {
  stdio: 'inherit',
  env: process.env,
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.kill(signal));
}
server.on('exit', (code) => process.exit(code ?? 0));
