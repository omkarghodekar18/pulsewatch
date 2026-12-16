import type { User, Alert, AlertEvent, Asset } from "@prisma/client";
import type { UserDto, AlertDto, AlertEventDto } from "@/shared/types";
import { parseEventData } from "@/server/modules/alerts/alerts.service";

/** Row → DTO serialization (timestamps to ISO strings, prices stay strings). */

export function toUserDto(user: User): UserDto {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    themePreference: user.themePreference === "light" ? "light" : "dark",
    defaultRepeatIntervalSeconds: user.defaultRepeatIntervalSeconds,
    createdAt: user.createdAt.toISOString(),
  };
}

export function toAlertDto(alert: Alert & { asset: Asset }): AlertDto {
  return {
    id: alert.id,
    asset: { symbol: alert.asset.symbol, name: alert.asset.name },
    condition: alert.condition as AlertDto["condition"],
    targetPrice: alert.targetPrice,
    status: alert.status as AlertDto["status"],
    expiryAt: alert.expiryAt.toISOString(),
    repeatIntervalSeconds: alert.repeatIntervalSeconds,
    triggeredAt: alert.triggeredAt ? alert.triggeredAt.toISOString() : null,
    triggerPrice: alert.triggerPrice,
    nextNotificationAt: alert.nextNotificationAt
      ? alert.nextNotificationAt.toISOString()
      : null,
    lastNotificationAt: alert.lastNotificationAt
      ? alert.lastNotificationAt.toISOString()
      : null,
    createdVia: alert.createdVia as AlertDto["createdVia"],
    createdAt: alert.createdAt.toISOString(),
    updatedAt: alert.updatedAt.toISOString(),
  };
}

export function toAlertEventDto(event: AlertEvent): AlertEventDto {
  return {
    id: event.id,
    eventType: event.eventType,
    eventData: parseEventData(event),
    createdAt: event.createdAt.toISOString(),
  };
}
