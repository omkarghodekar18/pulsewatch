/**
 * Next.js instrumentation hook — starts the embedded background workers inside
 * the web server process (dev/preview convenience).
 *
 * For production deployments with separate worker processes (PM2), set
 * EMBEDDED_WORKERS=false and run e.g. `npm run worker:all` — the same worker
 * modules run in their own processes.
 */

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Never boot workers during `next build` static generation.
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  const { env } = await import("@/server/config/env");
  const { logger } = await import("@/server/lib/logger");

  if (!env.EMBEDDED_WORKERS) {
    logger.info("embedded workers disabled (run standalone worker processes instead)");
    return;
  }

  const { startAllWorkers } = await import("@/server/workers/runtime");
  try {
    await startAllWorkers();
  } catch (error) {
    logger.error("failed to start embedded workers", { err: (error as Error).message });
  }
}
