/**
 * Standalone worker entry — `npm run worker:all` (or worker:alerts, …).
 * The exact same worker modules that the Next.js server can embed run here
 * as their own process, ready for PM2 and later separate servers.
 */

try {
  process.loadEnvFile();
} catch {
  // .env optional when the environment is fully configured via the shell
}

// Module marker: without a top-level import/export TypeScript compiles this
// file as a global script, colliding with other scripts' `main`.
export {};

const arg = process.argv.find((a) => a.startsWith("--only="));
const requested = (arg?.slice("--only=".length) ?? "all")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const allowed = ["market-data", "alerts", "notifications", "expiry", "all"] as const;
type WorkerSelection = (typeof allowed)[number];

const selected = requested.filter((name): name is WorkerSelection =>
  (allowed as readonly string[]).includes(name),
);

if (selected.length === 0) {
  console.error(`No valid workers selected. Use --only=all or a comma-separated list of: ${allowed.join(", ")}`);
  process.exit(1);
}

async function main() {
  const { runWorkersUntilSignal } = await import("@/server/workers/runtime");
  await runWorkersUntilSignal(selected);
}

main().catch((error) => {
  console.error("worker bootstrap failed:", error);
  process.exit(1);
});
