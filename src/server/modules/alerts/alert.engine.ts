import { prisma } from "@/server/lib/prisma";
import { logger } from "@/server/lib/logger";
import { conditionMet } from "@/server/lib/decimal";
import { getFreshQuotesByAsset } from "../market-data/price-store";
import { recordEvent } from "./alerts.service";

/**
 * Alert evaluation engine — used by the alert-monitor worker.
 *
 * Concurrency contract: triggers and expiry transitions use conditional
 * UPDATEs (`updateMany` with status guards) so the outcome is atomic at the
 * database level. Two workers evaluating the same alert cannot both win the
 * transition — only the one whose UPDATE affects exactly 1 row proceeds.
 */

const log = logger.child({ module: "alert-engine" });

export interface MonitorStats {
  evaluated: number;
  triggered: number;
  skippedStale: number;
  freshAssets: number;
}

/**
 * One monitoring pass:
 *  1. fetch fresh quotes ONCE (shared for all alerts of that asset),
 *  2. load ACTIVE, unexpired alerts for assets that have fresh prices,
 *  3. evaluate with exact decimal math,
 *  4. trigger atomically.
 */
export async function evaluateActiveAlerts(): Promise<MonitorStats> {
  const freshQuotes = await getFreshQuotesByAsset();
  const freshAssetIds = [...freshQuotes.keys()];
  if (freshAssetIds.length === 0) {
    return { evaluated: 0, triggered: 0, skippedStale: 0, freshAssets: 0 };
  }

  const dueAlerts = await prisma.alert.findMany({
    where: {
      status: "ACTIVE",
      expiryAt: { gt: new Date() },
      assetId: { in: freshAssetIds },
    },
    include: { asset: true },
  });

  let triggered = 0;
  for (const alert of dueAlerts) {
    const quote = freshQuotes.get(alert.assetId);
    if (!quote) continue;

    const met = conditionMet(alert.condition as "ABOVE" | "BELOW", quote.price, alert.targetPrice);
    if (!met) continue;

    const won = await tryTriggerAlert(alert.id, {
      triggerPrice: quote.price,
      provider: quote.provider,
      sourceLabel: quote.sourceLabel,
      providerTimestamp: quote.providerTimestamp,
    });

    if (won) {
      triggered += 1;
      log.info("alert triggered", {
        alertId: alert.id,
        symbol: alert.asset.symbol,
        condition: alert.condition,
        target: alert.targetPrice,
        triggerPrice: quote.price,
      });
    }
  }

  return {
    evaluated: dueAlerts.length,
    triggered,
    skippedStale: 0,
    freshAssets: freshAssetIds.length,
  };
}

/**
 * Atomic ACTIVE → TRIGGERED transition. Only the caller whose conditional
 * UPDATE matched proceeds to schedule notifications; everyone else loses
 * silently (no duplicate triggers, no in-memory flags).
 */
export async function tryTriggerAlert(
  alertId: string,
  context: { triggerPrice: string; provider: string; sourceLabel: string; providerTimestamp: Date },
): Promise<boolean> {
  const now = new Date();

  const result = await prisma.alert.updateMany({
    where: { id: alertId, status: "ACTIVE", expiryAt: { gt: now } },
    data: {
      status: "TRIGGERED",
      triggeredAt: now,
      triggerPrice: context.triggerPrice,
      nextNotificationAt: now, // the notification worker sends immediately
      lastNotificationAt: null,
      deliveryAttempts: 0,
    },
  });

  if (result.count !== 1) {
    return false; // another worker won the race, alert paused/stopped/expired meanwhile
  }

  await recordEvent(alertId, "TRIGGERED", {
    triggerPrice: context.triggerPrice,
    provider: context.provider,
    sourceLabel: context.sourceLabel,
    providerTimestamp: context.providerTimestamp.toISOString(),
  });

  return true;
}

export interface ExpiryStats {
  expired: number;
}

/**
 * Mandatory-expiry sweep: ACTIVE and TRIGGERED alerts whose expiry has
 * passed become EXPIRED — monitoring and reminders stop permanently.
 */
export async function expireDueAlerts(): Promise<ExpiryStats> {
  const now = new Date();
  const due = await prisma.alert.findMany({
    where: {
      status: { in: ["ACTIVE", "TRIGGERED"] },
      expiryAt: { lte: now },
    },
    select: { id: true, status: true },
  });

  let expired = 0;
  for (const alert of due) {
    // Conditional update keeps the transition race-free across workers.
    const result = await prisma.alert.updateMany({
      where: { id: alert.id, status: { in: ["ACTIVE", "TRIGGERED"] }, expiryAt: { lte: now } },
      data: {
        status: "EXPIRED",
        nextNotificationAt: null,
      },
    });
    if (result.count === 1) {
      expired += 1;
      await recordEvent(alert.id, "EXPIRED", { from: alert.status });
    }
  }

  return { expired };
}
