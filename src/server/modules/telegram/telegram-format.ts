import { formatPrice } from "@/server/lib/decimal";
import { humanizeDuration } from "@/shared/duration";
import { PROVIDER_LABELS } from "@/shared/constants";
import type { InlineButton } from "./telegram.transport";

/**
 * Message templates for the Telegram bot. Plain, information-dense formatting
 * matching the product spec (trigger template, price display with provider +
 * freshness, alert listings, help text).
 */

export interface AlertMessageContext {
  id: string;
  shortId: string; // "#12" style, last 4-6 chars for humans
  symbol: string;
  condition: "ABOVE" | "BELOW";
  targetPrice: string;
  triggerPrice: string | null;
  triggeredAt: Date | null;
  status: string;
  expiryAt: Date;
  repeatIntervalSeconds: number;
  provider?: string | null;
  sourceLabel?: string | null;
}

function timeLabel(date: Date): string {
  return date.toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

/** Inline buttons for triggered/reminder notifications. */
export function alertActionButtons(alertId: string): InlineButton[][] {
  return [
    [
      { text: "Pause", callbackData: `pause:${alertId}` },
      { text: "Stop", callbackData: `stop:${alertId}` },
    ],
  ];
}

export function triggeredMessage(alert: AlertMessageContext): string {
  const lines = [
    "PRICE ALERT TRIGGERED",
    "",
    `Asset: ${alert.symbol}`,
    `Condition: ${alert.condition}`,
    `Target: ${formatPrice(alert.targetPrice)}`,
    `Current Price: ${formatPrice(alert.triggerPrice ?? "")}`,
    `Time: ${timeLabel(alert.triggeredAt ?? new Date())}`,
    "",
    `Alert ID: ${alert.shortId}`,
    "",
    `You will receive another reminder in ${humanizeDuration(
      alert.repeatIntervalSeconds * 1000,
    )} until you pause or stop this alert.`,
  ];
  if (alert.expiryAt) {
    lines.push("", `Expires: ${timeLabel(alert.expiryAt)}`);
  }
  return lines.join("\n");
}

export function reminderMessage(alert: AlertMessageContext, currentPrice: string | null): string {
  const lines = [
    "PRICE ALERT REMINDER",
    "",
    `Asset: ${alert.symbol}`,
    `Condition: ${alert.condition}`,
    `Target: ${formatPrice(alert.targetPrice)}`,
    `Triggered at: ${formatPrice(alert.triggerPrice ?? "")} (${timeLabel(alert.triggeredAt ?? new Date())})`,
  ];
  if (currentPrice) {
    lines.push(`Current Price: ${formatPrice(currentPrice)}`);
  }
  lines.push(
    "",
    `Alert ID: ${alert.shortId}`,
    "",
    `Next reminder in ${humanizeDuration(alert.repeatIntervalSeconds * 1000)}. Pause or stop to end reminders.`,
    `Expires: ${timeLabel(alert.expiryAt)}`,
  );
  return lines.join("\n");
}

export function priceMessage(asset: {
  symbol: string;
  name: string;
  quote: {
    price: string;
    provider: string;
    sourceLabel: string;
    providerTimestamp: string;
    receivedAt: string;
    isStale: boolean;
    health: string;
    changePercent: string | null;
  } | null;
}): string {
  if (!asset.quote) {
    return `No price data for ${asset.symbol} yet. Please try again shortly.`;
  }

  const quote = asset.quote;
  const label = PROVIDER_LABELS[quote.sourceLabel === "SIMULATED" ? "SIMULATED" : quote.provider] ?? quote.provider;
  const freshness = quote.isStale || quote.health !== "ok" ? "STALE" : "FRESH";
  const lines = [
    `${asset.symbol} — ${asset.name}`,
    "",
    `Price: ${formatPrice(quote.price)} USD`,
  ];
  if (quote.changePercent !== null) {
    lines.push(`24h change: ${quote.changePercent}%`);
  }
  lines.push(
    `Provider: ${label}${quote.sourceLabel === "SIMULATED" ? " (simulated feed — not real prices)" : ""}`,
    `Updated: ${timeLabel(new Date(quote.providerTimestamp))}`,
    `Freshness: ${freshness}`,
  );
  return lines.join("\n");
}

export function alertListMessage(
  alerts: Array<AlertMessageContext & { extra?: string }>,
  pageNote?: string,
): string {
  if (alerts.length === 0) {
    return "You have no alerts. Create one with:\n/create XAUUSD below 3200 expiry=2h";
  }
  const lines = alerts.map((alert) => {
    const parts = [
      `${alert.shortId} ${alert.symbol} ${alert.condition.toLowerCase()} ${formatPrice(alert.targetPrice)}`,
      `    status: ${alert.status.toLowerCase()}, expires ${timeLabel(alert.expiryAt)}`,
    ];
    if (alert.extra) parts.push(`    ${alert.extra}`);
    return parts.join("\n");
  });
  const header = ["YOUR ALERTS", ""];
  return [...header, ...lines, ...(pageNote ? ["", pageNote] : [])].join("\n");
}

export function helpText(): string {
  return [
    "COMMANDS",
    "",
    "Create alert (expiry required):",
    "/create XAUUSD below 3200 expiry=2h",
    "/create BTCUSD above 95000 expiry=1d",
    "/create ETHUSD below 2800 expiry=6h repeat=5m",
    "",
    "Aliases: gold→XAUUSD, bitcoin→BTCUSD, ethereum→ETHUSD",
    "",
    "List alerts: /alerts",
    "Details: /status 12",
    "Controls: /pause 12 · /resume 12 · /stop 12 · /delete 12",
    "",
    "Watchlist: /watchlist · /addasset XAUUSD · /removeasset XAUUSD",
    "Prices: /price XAUUSD",
    "",
    "Link your web account: /link TOKEN",
    "",
    "Expiry durations: 30m, 2h, 6h, 1d, 3d, or a datetime (2030-01-31T14:30).",
    "Reminders repeat every minute after triggering until paused, stopped or expired.",
  ].join("\n");
}

export function startText(): string {
  return [
    "Welcome to the price alert bot.",
    "",
    "1. Create an account on the web dashboard.",
    "2. In Settings, generate a one-time linking token.",
    "3. Send /link TOKEN here.",
    "",
    "Then you can create and manage alerts from Telegram:",
    "/help — all commands",
  ].join("\n");
}

export function usageError(helpLine?: string): string {
  const lines = [
    "I couldn't understand that.",
    "",
    "Usage:",
    "/create XAUUSD below 3200 expiry=2h",
    "/create BTCUSD above 95000 expiry=1d repeat=5m",
  ];
  if (helpLine) lines.push("", helpLine);
  return lines.join("\n");
}
