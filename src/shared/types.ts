import type { AlertConditionT, AlertStatusT } from "./constants";

/**
 * API DTOs — serialized shapes returned by the REST API (timestamps are ISO
 * strings, prices are canonical decimal strings to avoid float issues).
 */

export type Envelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; details?: unknown } };

export type Price = string;

export interface UserDto {
  id: string;
  email: string;
  name: string;
  themePreference: "dark" | "light";
  defaultRepeatIntervalSeconds: number;
  createdAt: string;
}

export type QuoteHealth = "ok" | "stale" | "error";

export interface QuoteDto {
  price: Price;
  provider: string;
  /** "SIMULATED" when the dev-only mock feed is active, otherwise "". */
  sourceLabel: string;
  providerTimestamp: string;
  receivedAt: string;
  isStale: boolean;
  health: QuoteHealth;
  lastError: string | null;
  /** Percentage change vs. the 24h-old snapshot, when a reliable reference exists. */
  changePercent: string | null;
}

export interface AssetDto {
  id: string;
  symbol: string;
  name: string;
  baseCurrency: string;
  quoteCurrency: string;
  provider: string;
  isActive: boolean;
  sortOrder: number;
}

export interface AssetWithQuoteDto extends AssetDto {
  quote: QuoteDto | null;
  inWatchlist: boolean;
  activeAlertCount: number;
}

export interface AlertDto {
  id: string;
  asset: { symbol: string; name: string };
  condition: AlertConditionT;
  targetPrice: Price;
  status: AlertStatusT;
  expiryAt: string;
  repeatIntervalSeconds: number;
  triggeredAt: string | null;
  triggerPrice: Price | null;
  nextNotificationAt: string | null;
  lastNotificationAt: string | null;
  createdVia: "web" | "telegram";
  createdAt: string;
  updatedAt: string;
}

export interface AlertEventDto {
  id: string;
  eventType: string;
  eventData: Record<string, unknown>;
  createdAt: string;
}

export interface AlertDetailDto extends AlertDto {
  events: AlertEventDto[];
}

export interface AlertListDto {
  items: AlertDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface TelegramStatusDto {
  mode: "api" | "simulator" | "disabled";
  linked: boolean;
  telegramUsername: string | null;
  linkedAt: string | null;
}

export interface ProviderStatusDto {
  provider: string;
  symbols: string[];
  health: QuoteHealth;
  lastReceivedAt: string | null;
  lastError: string | null;
}

export interface WorkerStatusDto {
  name: string;
  status: "ok" | "error";
  lastRunAt: string | null;
  lastOkAt: string | null;
  detail: string | null;
}

export interface PricePoint {
  t: string; // ISO
  price: string;
  providerTimestamp: string;
}

export interface DashboardOverviewDto {
  assets: AssetWithQuoteDto[];
  counts: { activeAlerts: number; triggeredAlerts: number; totalAlerts: number };
  recentEvents: Array<{
    id: string;
    eventType: string;
    createdAt: string;
    alert: { id: string; symbol: string; condition: AlertConditionT; targetPrice: Price } | null;
  }>;
  providers: ProviderStatusDto[];
  workers: WorkerStatusDto[];
  telegram: TelegramStatusDto;
}
