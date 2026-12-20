/**
 * Shared constants — used by both the web frontend and the server modules.
 */

export const APP_NAME = "PulseWatch";
export const APP_TAGLINE = "Price alerts that actually reach you";

export const ASSET_SYMBOLS = {
  XAUUSD: "XAUUSD",
  EURUSD: "EURUSD",
  GBPUSD: "GBPUSD",
  USDJPY: "USDJPY",
  AUDUSD: "AUDUSD",
  BTCUSD: "BTCUSD",
  ETHUSD: "ETHUSD",
} as const;

export const ALERT_CONDITIONS = ["ABOVE", "BELOW"] as const;
export type AlertConditionT = (typeof ALERT_CONDITIONS)[number];

export const ALERT_STATUSES = [
  "ACTIVE",
  "TRIGGERED",
  "PAUSED",
  "STOPPED",
  "EXPIRED",
] as const;
export type AlertStatusT = (typeof ALERT_STATUSES)[number];

/** Expiry presets offered in the UI and accepted in expiry= durations. */
export const EXPIRY_PRESETS = [
  { value: "30m", label: "30 minutes" },
  { value: "2h", label: "2 hours" },
  { value: "6h", label: "6 hours" },
  { value: "1d", label: "1 day" },
  { value: "3d", label: "3 days" },
  { value: "custom", label: "Custom date & time" },
] as const;

export const REPEAT_PRESETS = [
  { value: 60, label: "1 minute" },
  { value: 300, label: "5 minutes" },
  { value: 900, label: "15 minutes" },
  { value: 3600, label: "1 hour" },
] as const;

export const MIN_REPEAT_INTERVAL_SECONDS = 10;
export const MAX_REPEAT_INTERVAL_SECONDS = 86_400;
export const DEFAULT_REPEAT_INTERVAL_SECONDS = 60;

export const MIN_ALERT_EXPIRY_MS = 60_000; // 1 minute
export const MAX_ALERT_EXPIRY_DAYS = 90;

export const ALERT_STATUS_META: Record<
  AlertStatusT,
  { label: string; tone: "success" | "warning" | "muted" | "danger" | "accent" }
> = {
  ACTIVE: { label: "Active", tone: "accent" },
  TRIGGERED: { label: "Triggered", tone: "warning" },
  PAUSED: { label: "Paused", tone: "muted" },
  STOPPED: { label: "Stopped", tone: "danger" },
  EXPIRED: { label: "Expired", tone: "muted" },
};

/** Telegram command aliases → asset symbols. */
export const ASSET_ALIASES: Record<string, string> = {
  gold: "XAUUSD",
  xau: "XAUUSD",
  xauusd: "XAUUSD",
  euro: "EURUSD",
  eur: "EURUSD",
  eurusd: "EURUSD",
  pound: "GBPUSD",
  gbp: "GBPUSD",
  gbpusd: "GBPUSD",
  cable: "GBPUSD",
  yen: "USDJPY",
  jpy: "USDJPY",
  usdjpy: "USDJPY",
  aussie: "AUDUSD",
  aud: "AUDUSD",
  audusd: "AUDUSD",
  bitcoin: "BTCUSD",
  btc: "BTCUSD",
  btcusd: "BTCUSD",
  ethereum: "ETHUSD",
  eth: "ETHUSD",
  ethusd: "ETHUSD",
};

export const PROVIDER_LABELS: Record<string, string> = {
  MT5: "MT5 Gateway",
};

export const API_PREFIX = "/api/v1";

export const POLL_INTERVALS = {
  dashboard: 15_000,
  prices: 12_000,
  botSimulator: 3_000,
} as const;
