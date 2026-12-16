import { prisma } from "@/server/lib/prisma";
import { logger } from "@/server/lib/logger";
import type { DashboardOverviewDto } from "@/shared/types";
import { listAssets } from "../assets/assets.service";

/**
 * Dashboard overview aggregation — prices for supported assets, alert counts,
 * recent activity, provider + worker health, and Telegram link state.
 */

const log = logger.child({ module: "dashboard" });

export async function getOverview(userId: string): Promise<DashboardOverviewDto> {
  const [assets, activeAlerts, triggeredAlerts, totalAlerts, telegramAccount, events, workers] =
    await Promise.all([
      listAssets(userId),
      prisma.alert.count({ where: { userId, status: "ACTIVE" } }),
      prisma.alert.count({ where: { userId, status: "TRIGGERED" } }),
      prisma.alert.count({ where: { userId } }),
      prisma.telegramAccount.findUnique({ where: { userId } }),
      prisma.alertEvent.findMany({
        where: { alert: { userId } },
        orderBy: { createdAt: "desc" },
        take: 10,
        include: {
          alert: { include: { asset: true } },
        },
      }),
      prisma.workerHeartbeat.findMany(),
    ]);

  // Provider-level health derived from the asset quotes.
  const providerMap = new Map<
    string,
    { symbols: string[]; health: "ok" | "stale" | "error"; lastReceivedAt: Date | null }
  >();
  for (const asset of assets) {
    const existing = providerMap.get(asset.provider) ?? {
      symbols: [],
      health: "ok" as const,
      lastReceivedAt: null,
    };
    existing.symbols.push(asset.symbol);
    if (asset.quote) {
      const received = new Date(asset.quote.receivedAt);
      if (!existing.lastReceivedAt || received > existing.lastReceivedAt) {
        existing.lastReceivedAt = received;
      }
      if (asset.quote.health === "error") existing.health = "error";
      else if (asset.quote.health === "stale" && existing.health !== "error") {
        existing.health = "stale";
      }
    } else if (existing.health !== "error") {
      existing.health = "error";
    }
    providerMap.set(asset.provider, existing);
  }

  const recentEvents = events.map((event) => ({
    id: event.id,
    eventType: event.eventType,
    createdAt: event.createdAt.toISOString(),
    alert: event.alert
      ? {
          id: event.alert.id,
          symbol: event.alert.asset.symbol,
          condition: event.alert.condition as "ABOVE" | "BELOW",
          targetPrice: event.alert.targetPrice,
        }
      : null,
  }));

  log.debug("overview built", { userId, activeAlerts, triggeredAlerts });

  return {
    assets,
    counts: { activeAlerts, triggeredAlerts, totalAlerts },
    recentEvents,
    providers: [...providerMap.entries()].map(([provider, info]) => ({
      provider,
      symbols: info.symbols,
      health: info.health,
      lastReceivedAt: info.lastReceivedAt ? info.lastReceivedAt.toISOString() : null,
      lastError: null,
    })),
    workers: workers.map((worker) => ({
      name: worker.id,
      status: worker.status as "ok" | "error",
      lastRunAt: worker.lastRunAt.toISOString(),
      lastOkAt: worker.lastOkAt ? worker.lastOkAt.toISOString() : null,
      detail: worker.detail,
    })),
    telegram: {
      // mode injected by the caller route (keeps env out of DTO assembly)
      mode: "simulator",
      linked: telegramAccount !== null && telegramAccount.isActive,
      telegramUsername: telegramAccount?.telegramUsername ?? null,
      linkedAt: telegramAccount?.linkedAt ? telegramAccount.linkedAt.toISOString() : null,
    },
  };
}
