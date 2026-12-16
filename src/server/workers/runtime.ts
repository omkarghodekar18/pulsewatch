import { logger } from "@/server/lib/logger";
import { env } from "@/server/config/env";
import { buildProviders } from "../modules/market-data/registry";
import { acceptQuote, markProviderHealth, recordSnapshot } from "../modules/market-data/price-store";
import type { MarketDataProvider, RawQuote } from "../modules/market-data/types";
import { enableSqliteWal } from "@/server/lib/prisma-wal";
import { writeHeartbeat } from "./heartbeat";
import { evaluateActiveAlerts, expireDueAlerts } from "../modules/alerts/alert.engine";
import { processDueNotifications } from "../modules/notifications/notifications.service";

/**
 * Worker runtime — DB-backed scheduling, heartbeats, graceful shutdown.
 *
 * Design points:
 *  - every tick is idempotent and guarded by conditional DB updates, so any
 *    number of worker instances can run concurrently without double work
 *  - all schedule state lives in the database (restart-safe)
 *  - recursive setTimeout loops prevent overlapping ticks
 *  - providers/loops are stopped cleanly on SIGINT/SIGTERM
 */

const log = logger.child({ module: "workers" });

export type WorkerName = "market-data" | "alert-monitor" | "notifications" | "expiry";

// ---------------------------------------------------------------------------
// Loop primitive
// ---------------------------------------------------------------------------

export interface LoopHandle {
  stop(): Promise<void>;
}

/**
 * Interval loop that never overlaps ticks and never crashes the process.
 * `runAtStart` executes the first tick immediately (useful for restartable
 * short jobs, avoided for the snapshot cadence).
 */
function createLoop(
  name: WorkerName,
  intervalMs: number,
  tick: () => Promise<string | void>,
): LoopHandle {
  let timer: NodeJS.Timeout | null = null;
  let stopping = false;
  let busy = false;

  async function run(): Promise<void> {
    if (busy || stopping) return;
    busy = true;
    try {
      const result = await tick();
      await writeHeartbeat(name, "ok", typeof result === "string" ? result : undefined);
    } catch (error) {
      const message = (error as Error).message;
      log.error("worker tick failed", { name, err: message });
      await writeHeartbeat(name, "error", message.slice(0, 200));
    } finally {
      busy = false;
    }
    if (!stopping) {
      timer = setTimeout(() => void run(), intervalMs);
    }
  }

  void run();

  return {
    async stop() {
      stopping = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

// ---------------------------------------------------------------------------
// Market data worker
// ---------------------------------------------------------------------------

export interface MarketDataHandle extends LoopHandle {
  providers: MarketDataProvider[];
}

export async function startMarketDataWorker(): Promise<MarketDataHandle> {
  await enableSqliteWal();

  const providers = await buildProviders();

  for (const provider of providers) {
    const onQuote = (quote: RawQuote) => {
      acceptQuote(quote).catch((err) =>
        log.error("quote persist failed", { symbol: quote.symbol, err: (err as Error).message }),
      );
    };
    const onHealth = (event: {
      provider: string;
      health: "ok" | "stale" | "error";
      detail?: string;
    }) => {
      markProviderHealth(
        event.provider as "XAUS" | "COINBASE" | "SIMULATED",
        event.health,
        event.detail,
      ).catch(() => undefined);
    };
    provider.start(onQuote, onHealth);
  }

  // Snapshot loop: persist history on its own cadence (never per tick).
  const snapshotLoop = createLoop("market-data", env.SNAPSHOT_INTERVAL_MS, async () => {
    for (const provider of providers) {
      for (const asset of provider.assets) {
        await recordSnapshot(asset.symbol);
      }
    }
  });

  return {
    providers,
    async stop() {
      await snapshotLoop.stop();
      for (const provider of providers) {
        await provider.stop();
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Alert monitor / notification / expiry workers
// ---------------------------------------------------------------------------

export function startAlertMonitorWorker(): LoopHandle {
  return createLoop("alert-monitor", env.ALERT_MONITOR_INTERVAL_MS, async () => {
    const stats = await evaluateActiveAlerts();
    return `fresh=${stats.freshAssets} evaluated=${stats.evaluated} triggered=${stats.triggered}`;
  });
}

export function startNotificationWorker(): LoopHandle {
  return createLoop("notifications", env.NOTIFICATION_WORKER_INTERVAL_MS, async () => {
    const stats = await processDueNotifications();
    return `claimed=${stats.claimed} sent=${stats.sent} failed=${stats.failed} skipped=${stats.skipped}`;
  });
}

export function startExpiryWorker(): LoopHandle {
  return createLoop("expiry", env.EXPIRY_WORKER_INTERVAL_MS, async () => {
    const stats = await expireDueAlerts();
    return `expired=${stats.expired}`;
  });
}

// ---------------------------------------------------------------------------
// Combined runtime
// ---------------------------------------------------------------------------

export interface AllWorkers {
  stop(): Promise<void>;
}

const running = { started: false, handles: [] as LoopHandle[] };

export async function startAllWorkers(): Promise<AllWorkers> {
  if (running.started) {
    log.warn("workers already started — skipping duplicate start");
    return { stop: async () => undefined };
  }
  running.started = true;

  const marketData = await startMarketDataWorker();
  const monitor = startAlertMonitorWorker();
  const notifications = startNotificationWorker();
  const expiry = startExpiryWorker();

  running.handles = [marketData, monitor, notifications, expiry];
  log.info("all workers started", {
    telegramMode: env.TELEGRAM_MODE,
    simulatedPrices: env.ENABLE_SIMULATED_PRICES,
    providers: marketData.providers.map((p) => p.name),
  });

  return {
    async stop() {
      for (const handle of running.handles) {
        try {
          await handle.stop();
        } catch (error) {
          log.warn("worker stop failed", { err: (error as Error).message });
        }
      }
      running.handles = [];
      running.started = false;
      log.info("all workers stopped");
    },
  };
}

/** For standalone worker entrypoints: run selected workers until SIGINT/SIGTERM. */
export async function runWorkersUntilSignal(
  names: Array<"market-data" | "alerts" | "notifications" | "expiry" | "all">,
): Promise<void> {
  const handles: LoopHandle[] = [];

  if (names.includes("market-data") || names.includes("all")) {
    handles.push(await startMarketDataWorker());
  }
  if (names.includes("alerts") || names.includes("all")) {
    handles.push(startAlertMonitorWorker());
  }
  if (names.includes("notifications") || names.includes("all")) {
    handles.push(startNotificationWorker());
  }
  if (names.includes("expiry") || names.includes("all")) {
    handles.push(startExpiryWorker());
  }

  if (handles.length === 0) {
    log.error("no workers selected");
    process.exit(1);
  }

  log.info("workers running (standalone)", { names });

  const shutdown = async (signal: string) => {
    log.info("shutting down", { signal });
    for (const handle of handles) {
      try {
        await handle.stop();
      } catch {
        // best effort
      }
    }
    const { prisma } = await import("@/server/lib/prisma");
    await prisma.$disconnect().catch(() => undefined);
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}
