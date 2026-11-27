// Production start: runs the server with NODE_ENV=production so the
// app trusts one proxy hop (see server.js) and behaves like it will on
// a host. Usage:
//
//   node scripts/start-prod.js
//
// All settings still come from the environment (.env or the host's own
// variables) — nothing is hardcoded here.

process.env.NODE_ENV = process.env.NODE_ENV || 'production';

const { spawn } = await import('node:child_process');
const server = spawn(process.execPath, ['server/server.js'], {
  stdio: 'inherit',
  env: process.env,
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.kill(signal));
}
server.on('exit', (code) => process.exit(code ?? 0));
