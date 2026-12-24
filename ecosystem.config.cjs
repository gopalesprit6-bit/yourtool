// PM2 process file for YourTool (production).
//
//   pm2 start ecosystem.config.cjs
//   pm2 save            # remember the process list across reboots
//   pm2 startup         # prints the command that hooks PM2 into boot
//
// The app itself is scripts/start-prod.js, which runs the server
// with NODE_ENV=production. Nothing is hardcoded here: the port, the
// session secret, the payment keys and every other setting still
// come from the environment (.env on the VPS, or the host's own
// variables) — see the go-live checklist in the README.
module.exports = {
  apps: [
    {
      name: 'yourtool',
      script: 'scripts/start-prod.js',
      // One process: the server keeps its conversion queue, rate
      // limits and daily counters in memory, so two processes would
      // each enforce half the limits and queue half the work.
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
      },
      // Never watch files in production — a restart must be a
      // deliberate deploy, not a stray write.
      watch: false,
      // A crash restarts after 3 seconds, up to 10 times in a row;
      // past that PM2 stops trying and the process shows as
      // errored, so a boot loop cannot spin forever.
      max_restarts: 10,
      restart_delay: 3000,
      // The box is small (4 GB) and a conversion can hold 100 MB in
      // memory: restart the process if it ever grows past 512 MB
      // instead of letting it eat the machine.
      max_memory_restart: '512M',
    },
  ],
};
