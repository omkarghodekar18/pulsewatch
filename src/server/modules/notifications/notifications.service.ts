import { env } from "@/server/config/env";
import { prisma } from "@/server/lib/prisma";
import { logger } from "@/server/lib/logger";
import type { Alert, Asset, TelegramAccount, User } from "@prisma/client";
import { getTelegramTransport } from "../telegram/telegram.transport";
import { alertActionButtons, reminderMessage, triggeredMessage } from "../telegram/telegram-format";
import { recordEvent } from "../alerts/alerts.service";
import { formatPrice } from "@/server/lib/decimal";

/**
 * Notification worker logic.
 *
 * Delivery rules (from the spec):
 *  - after TRIGGERED, notify every repeatIntervalSeconds until pause/stop/expiry
 *  - the reminder worker only manages the notification schedule — market
 *    conditions are NOT re-evaluated for triggered alerts
 *  - multi-worker safety: claim via conditional UPDATE (next_notification_at is
 *    pushed forward for the claim window) — a second worker can never double-send
 *  - a failed Telegram call is recorded as FAILED and retried with exponential
 *    backoff; only an acknowledged send updates last_notification_at
 *
 * All state lives in PostgreSQL/SQLite: restart-safe, instance-safe.
 */

const log = logger.child({ module: "notifications" });

/** Backoff for failed deliveries: 15s, 30s, 60s, 120s, 300s (capped). */
const BACKOFF_STEPS_MS = [15_000, 30_000, 60_000, 120_000, 300_000];

export function backoffDelayMs(failedAttempts: number): number {
  const index = Math.min(failedAttempts, BACKOFF_STEPS_MS.length - 1);
  return BACKOFF_STEPS_MS[index]!;
}

type AlertWithRelations = Alert & {
  asset: Asset;
  user: User & { telegramAccount: TelegramAccount | null };
};

export interface NotificationStats {
  sent: number;
  failed: number;
  skipped: number;
  claimed: number;
}

/**
 * One notification pass: find due TRIGGERED alerts, claim, send, schedule.
 * Market condition is not evaluated — reminders are time-based only.
 */
export async function processDueNotifications(): Promise<NotificationStats> {
  const stats: NotificationStats = { sent: 0, failed: 0, skipped: 0, claimed: 0 };
  const now = new Date();
  const claimUntil = new Date(now.getTime() + env.NOTIFICATION_CLAIM_WINDOW_SECONDS * 1000);

  const due = await prisma.alert.findMany({
    where: {
      status: "TRIGGERED",
      nextNotificationAt: { lte: now },
      expiryAt: { gt: now },
    },
    include: {
      asset: true,
      user: { include: { telegramAccount: true } },
    },
    orderBy: { nextNotificationAt: "asc" },
    take: 50,
  });

  if (due.length === 0) return stats;

  const transport = getTelegramTransport();

  for (const alert of due) {
    const telegram = alert.user.telegramAccount;
    const shortId = shortAlertId(alert.id);

    if (!telegram || !telegram.isActive) {
      // Linked nowhere — reschedule without spamming attempts; expiry ends it.
      await prisma.alert.update({
        where: { id: alert.id },
        data: { nextNotificationAt: new Date(now.getTime() + alert.repeatIntervalSeconds * 1000) },
      });
      stats.skipped += 1;
      continue;
    }

    // Claim atomically: only the worker whose UPDATE hits 1 row proceeds.
    const claim = await prisma.alert.updateMany({
      where: {
        id: alert.id,
        status: "TRIGGERED",
        nextNotificationAt: { lte: now },
        expiryAt: { gt: now },
      },
      data: { nextNotificationAt: claimUntil },
    });
    if (claim.count !== 1) {
      stats.skipped += 1;
      continue;
    }
    stats.claimed += 1;

    const isFirst = alert.lastNotificationAt === null;
    const attemptNumber = alert.deliveryAttempts + 1;

    const text = isFirst
      ? triggeredMessage(toContext(alert, shortId))
      : reminderMessage(toContext(alert, shortId), currentPriceForDisplay(alert));

    const result = await transport.sendMessage(telegram.telegramChatId, text, {
      inlineButtons: alertActionButtons(alert.id),
    });

    if (result.ok) {
      const nextAt = new Date(now.getTime() + alert.repeatIntervalSeconds * 1000);
      await prisma.alert.update({
        where: { id: alert.id },
        data: {
          lastNotificationAt: now,
          nextNotificationAt: nextAt,
          deliveryAttempts: 0,
        },
      });
      await prisma.notificationAttempt.create({
        data: {
          alertId: alert.id,
          kind: isFirst ? "TRIGGER" : "REMINDER",
          status: "SENT",
          attemptNumber,
          dueAt: now,
          sentAt: new Date(),
          chatId: telegram.telegramChatId,
        },
      });
      await recordEvent(alert.id, "NOTIFICATION_SENT", {
        kind: isFirst ? "TRIGGER" : "REMINDER",
        chatId: telegram.telegramChatId,
        afterFailures: alert.deliveryAttempts,
      });
      stats.sent += 1;
    } else {
      const retryAt = new Date(now.getTime() + backoffDelayMs(alert.deliveryAttempts));
      await prisma.alert.update({
        where: { id: alert.id },
        data: {
          nextNotificationAt: retryAt,
          deliveryAttempts: { increment: 1 },
        },
      });
      await prisma.notificationAttempt.create({
        data: {
          alertId: alert.id,
          kind: isFirst ? "TRIGGER" : "REMINDER",
          status: "FAILED",
          attemptNumber,
          dueAt: now,
          error: result.error ?? "unknown error",
          chatId: telegram.telegramChatId,
        },
      });
      await recordEvent(alert.id, "NOTIFICATION_FAILED", {
        attempt: attemptNumber,
        error: result.error,
        retryAtMs: backoffDelayMs(alert.deliveryAttempts),
      });
      stats.failed += 1;
      log.warn("telegram delivery failed", {
        alertId: alert.id,
        attempt: attemptNumber,
        error: result.error,
      });
    }
  }

  return stats;
}

function shortAlertId(id: string): string {
  return `#${id.slice(-4).toUpperCase()}`;
}

function toContext(
  alert: AlertWithRelations,
  shortId: string,
): Parameters<typeof triggeredMessage>[0] {
  return {
    id: alert.id,
    shortId,
    symbol: alert.asset.symbol,
    condition: alert.condition as "ABOVE" | "BELOW",
    targetPrice: alert.targetPrice,
    triggerPrice: alert.triggerPrice,
    triggeredAt: alert.triggeredAt,
    status: alert.status,
    expiryAt: alert.expiryAt,
    repeatIntervalSeconds: alert.repeatIntervalSeconds,
    provider: null,
    sourceLabel: null,
  };
}

function currentPriceForDisplay(alert: AlertWithRelations): string | null {
  // Latest known price for context (informational only — never re-evaluated).
  return alert.triggerPrice ?? null;
}

/** Show price nicely in worker logs. */
export const debugPrice = formatPrice;
