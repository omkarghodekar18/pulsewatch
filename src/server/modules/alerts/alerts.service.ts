import { prisma } from "@/server/lib/prisma";
import { logger } from "@/server/lib/logger";
import { badRequest, conflict, notFound } from "@/server/lib/errors";
import { canonicalPrice } from "@/server/lib/decimal";
import { MAX_ALERT_EXPIRY_DAYS, MIN_ALERT_EXPIRY_MS } from "@/shared/constants";
import type { CreateAlertInput, ListAlertsQuery } from "./alert.schemas";
import type { Alert, AlertEvent, Asset, Prisma } from "@prisma/client";

/**
 * Alert lifecycle service — the single source of truth shared by the web API
 * and the Telegram bot (both use these exact functions).
 *
 * Status model:
 *   ACTIVE    → waiting for target price
 *   TRIGGERED → target reached; reminders active
 *   PAUSED    → temporarily paused (reminders + monitoring stopped)
 *   STOPPED   → permanently stopped by the user
 *   EXPIRED   → mandatory expiry reached
 *
 * Every transition is validated here (never trusted from the client) and
 * recorded in alert_events.
 */

const log = logger.child({ module: "alerts" });

type AlertWithAsset = Alert & { asset: Asset };

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export async function recordEvent(
  alertId: string,
  eventType: string,
  data: Record<string, unknown> = {},
): Promise<void> {
  await prisma.alertEvent.create({
    data: { alertId, eventType, eventData: JSON.stringify(data) },
  });
}

export function parseEventData(event: AlertEvent): Record<string, unknown> {
  try {
    return JSON.parse(event.eventData) as Record<string, unknown>;
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------

export async function createAlert(
  userId: string,
  input: CreateAlertInput,
  options: { via: "web" | "telegram"; defaultRepeatIntervalSeconds?: number },
): Promise<AlertWithAsset> {
  // Service-level validation (defense in depth — routes and the Telegram
  // parser validate too, but business rules live here).
  if (input.condition !== "ABOVE" && input.condition !== "BELOW") {
    throw badRequest('Condition must be "ABOVE" or "BELOW"');
  }
  if (!canonicalPrice(input.targetPrice) || input.targetPrice === "0") {
    throw badRequest("Target price must be a positive number");
  }
  if (
    input.repeatIntervalSeconds !== undefined &&
    (input.repeatIntervalSeconds < 10 || input.repeatIntervalSeconds > 86_400)
  ) {
    throw badRequest("Repeat interval must be between 10 seconds and 24 hours");
  }

  const asset = await prisma.asset.findUnique({ where: { symbol: input.assetSymbol.toUpperCase() } });
  if (!asset || !asset.isActive) {
    throw badRequest(`Unsupported asset "${input.assetSymbol}"`);
  }

  const now = Date.now();
  const expiryMs = input.expiryAt.getTime();
  if (expiryMs <= now) {
    throw badRequest("Expiry must be in the future");
  }
  if (expiryMs - now < MIN_ALERT_EXPIRY_MS) {
    throw badRequest(`Expiry must be at least ${MIN_ALERT_EXPIRY_MS / 60_000} minute(s) ahead`);
  }
  if (expiryMs - now > MAX_ALERT_EXPIRY_DAYS * 86_400_000) {
    throw badRequest(`Expiry cannot be more than ${MAX_ALERT_EXPIRY_DAYS} days ahead`);
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw notFound();

  const repeatIntervalSeconds =
    input.repeatIntervalSeconds ??
    options.defaultRepeatIntervalSeconds ??
    user.defaultRepeatIntervalSeconds ??
    60;

  const alert = await prisma.alert.create({
    data: {
      userId,
      assetId: asset.id,
      condition: input.condition,
      targetPrice: input.targetPrice,
      status: "ACTIVE",
      expiryAt: input.expiryAt,
      repeatIntervalSeconds,
      createdVia: options.via,
    },
    include: { asset: true },
  });

  await recordEvent(alert.id, "CREATED", {
    via: options.via,
    condition: input.condition,
    targetPrice: input.targetPrice,
    expiryAt: input.expiryAt.toISOString(),
    repeatIntervalSeconds,
  });

  log.info("alert created", { alertId: alert.id, userId, symbol: asset.symbol });
  return alert;
}

// ---------------------------------------------------------------------------
// Listing / detail
// ---------------------------------------------------------------------------

export async function listAlerts(
  userId: string,
  query: ListAlertsQuery,
  pagination: { page: number; pageSize: number },
): Promise<{ items: AlertWithAsset[]; total: number }> {
  const where: Prisma.AlertWhereInput = { userId };
  if (query.status) where.status = query.status;
  if (query.asset) where.asset = { symbol: { contains: query.asset.toUpperCase() } };
  if (query.q) {
    const q = query.q.toLowerCase();
    where.OR = [
      { asset: { symbol: { contains: q } } },
      { asset: { name: { contains: q } } },
    ];
  }

  const [items, total] = await prisma.$transaction([
    prisma.alert.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (pagination.page - 1) * pagination.pageSize,
      take: pagination.pageSize,
      include: { asset: true },
    }),
    prisma.alert.count({ where }),
  ]);

  return { items, total };
}

export async function getAlert(userId: string, alertId: string): Promise<AlertWithAsset> {
  const alert = await prisma.alert.findFirst({
    where: { id: alertId, userId },
    include: { asset: true },
  });
  // Deliberately 404 (not 403) to avoid leaking other users' alert ids.
  if (!alert) throw notFound("Alert not found");
  return alert;
}

export async function getAlertEvents(userId: string, alertId: string): Promise<AlertEvent[]> {
  await getAlert(userId, alertId); // ownership check
  return prisma.alertEvent.findMany({
    where: { alertId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}

// ---------------------------------------------------------------------------
// State transitions (shared by web + Telegram inline buttons)
// ---------------------------------------------------------------------------

export async function pauseAlert(userId: string, alertId: string): Promise<AlertWithAsset> {
  const alert = await getAlert(userId, alertId);

  if (alert.status !== "ACTIVE" && alert.status !== "TRIGGERED") {
    throw conflict(`Cannot pause an alert that is ${alert.status.toLowerCase()}`);
  }

  const updated = await prisma.alert.update({
    where: { id: alert.id },
    data: {
      status: "PAUSED",
      pausedFromStatus: alert.status,
      pausedAt: new Date(),
      nextNotificationAt: null, // reminders stop while paused
    },
    include: { asset: true },
  });

  await recordEvent(alert.id, "PAUSED", { from: alert.status });
  return updated;
}

export async function resumeAlert(userId: string, alertId: string): Promise<AlertWithAsset> {
  const alert = await getAlert(userId, alertId);

  if (alert.status !== "PAUSED") {
    throw conflict(`Cannot resume an alert that is ${alert.status.toLowerCase()}`);
  }
  if (alert.expiryAt.getTime() <= Date.now()) {
    throw conflict("This alert has already expired");
  }

  const previous = alert.pausedFromStatus ?? "ACTIVE";
  const now = new Date();

  const updated = await prisma.alert.update({
    where: { id: alert.id },
    data: {
      status: previous, // ACTIVE → monitor re-evaluates next tick; TRIGGERED → reminders resume
      pausedFromStatus: null,
      pausedAt: null,
      // If resuming a triggered alert, remind immediately.
      nextNotificationAt: previous === "TRIGGERED" ? now : null,
      deliveryAttempts: 0,
    },
    include: { asset: true },
  });

  await recordEvent(alert.id, "RESUMED", { to: previous });
  return updated;
}

export async function stopAlert(userId: string, alertId: string): Promise<AlertWithAsset> {
  const alert = await getAlert(userId, alertId);

  if (alert.status === "STOPPED" || alert.status === "EXPIRED") {
    throw conflict(`Alert is already ${alert.status.toLowerCase()}`);
  }
  if (alert.status !== "ACTIVE" && alert.status !== "TRIGGERED" && alert.status !== "PAUSED") {
    throw conflict(`Cannot stop an alert that is ${alert.status.toLowerCase()}`);
  }

  const updated = await prisma.alert.update({
    where: { id: alert.id },
    data: {
      status: "STOPPED",
      nextNotificationAt: null, // permanently stops reminders
    },
    include: { asset: true },
  });

  await recordEvent(alert.id, "STOPPED", { from: alert.status });
  return updated;
}

export async function deleteAlert(userId: string, alertId: string): Promise<void> {
  const alert = await getAlert(userId, alertId);
  await prisma.alert.delete({ where: { id: alert.id } });
  log.info("alert deleted", { alertId, userId });
}

// ---------------------------------------------------------------------------
// Helpers used by other modules
// ---------------------------------------------------------------------------

export async function countActiveAlertsForUserAsset(userId: string, assetId: string): Promise<number> {
  return prisma.alert.count({
    where: { userId, assetId, status: { in: ["ACTIVE", "TRIGGERED", "PAUSED"] } },
  });
}

export type { AlertWithAsset };
