// PM2 process definitions — PulseWatch on a single EC2 instance.
//
//   pm2 start deploy/ecosystem.config.cjs --env production
//   pm2 save && pm2 startup
//
// With EMBEDDED_WORKERS=false in .env, the web process runs the UI + REST API
// only; the four workers below are independent processes that can later be
// moved to separate servers unchanged.

module.exports = {
  apps: [
    {
      name: "pulsewatch-web",
      script: "node_modules/next/dist/bin/next",
      args: "start",
      cwd: "/opt/pulsewatch",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "512M",
      env: { NODE_ENV: "production" },
    },
    {
      name: "pulsewatch-worker-market-data",
      script: "node_modules/tsx/dist/cli.mjs",
      args: "scripts/run-worker.ts --only=market-data",
      cwd: "/opt/pulsewatch",
      autorestart: true,
      max_memory_restart: "300M",
      env: { NODE_ENV: "production" },
    },
    {
      name: "pulsewatch-worker-alerts",
      script: "node_modules/tsx/dist/cli.mjs",
      args: "scripts/run-worker.ts --only=alerts",
      cwd: "/opt/pulsewatch",
      autorestart: true,
      max_memory_restart: "300M",
      env: { NODE_ENV: "production" },
    },
    {
      name: "pulsewatch-worker-notifications",
      script: "node_modules/tsx/dist/cli.mjs",
      args: "scripts/run-worker.ts --only=notifications",
      cwd: "/opt/pulsewatch",
      autorestart: true,
      max_memory_restart: "300M",
      env: { NODE_ENV: "production" },
    },
    {
      name: "pulsewatch-worker-expiry",
      script: "node_modules/tsx/dist/cli.mjs",
      args: "scripts/run-worker.ts --only=expiry",
      cwd: "/opt/pulsewatch",
      autorestart: true,
      max_memory_restart: "300M",
      env: { NODE_ENV: "production" },
    },
  ],
};
