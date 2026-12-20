import { env } from "@/server/config/env";
import { logger } from "@/server/lib/logger";
import type {
  AssetSubscription,
  MarketDataProvider,
  ProviderHealth,
  ProviderHealthEvent,
  RawQuote,
} from "../../modules/market-data/types";

/**
 * MT5 Gateway provider — the single source of truth for all live prices.
 *
 * Contract (HTTP polling):
 *
 *   GET {MT5_GATEWAY_URL}/quotes?symbols=XAUUSD,EURUSD
 *   Authorization: Bearer {MT5_GATEWAY_TOKEN}        (only when configured)
 *
 *   200 →
 *   {
 *     "ok": true,
 *     "broker": "ICMarketsSC-Live",                   // optional, informational
 *     "quotes": [
 *       { "symbol": "XAUUSD", "bid": "3624.35", "ask": "3624.59",
 *         "time": "2026-12-21T09:30:12.345Z" }
 *     ]
 *   }
 *
 * Tolerances:
 *  - a bare top-level array is accepted in place of `{ ok, quotes }`
 *  - `bid`/`ask` may be JSON numbers or decimal strings; `ask` is optional
 *  - `time` may be ISO 8601, epoch seconds or epoch milliseconds
 *
 * The canonical price is `bid` (MetaTrader convention: charts and alerts are
 * built on bid). There is NO fallback provider and NO hardcoded price — when
 * the gateway is unreachable the feed simply stops, health goes `error`, and
 * the freshness budget flags every quote stale so no alert evaluates.
 */

const log = logger.child({ module: "provider:mt5" });

/** One quote row as received from the gateway (before normalization). */
interface GatewayTick {
  symbol: string;
  bid: string | number;
  ask?: string | number;
  time: string | number | Date;
}

interface GatewayPayload {
  ok?: boolean;
  broker?: string;
  quotes?: GatewayTick[];
}

export interface ParsedGateway {
  quotes: RawQuote[];
  broker?: string;
  /** Number of rows dropped (unknown symbol / invalid fields). */
  skipped: number;
}

/** Convert any accepted timestamp form to a Date; null when unusable. */
function parseTickTime(time: GatewayTick["time"]): Date | null {
  if (time instanceof Date) return Number.isNaN(time.getTime()) ? null : time;
  if (typeof time === "number") {
    // Heuristic: epoch milliseconds above ~2001-09, seconds below.
    const ms = time > 1e12 ? time : time * 1000;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof time === "string") {
    const date = new Date(time);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

/** Canonical decimal string or null (never a float, never garbage). */
function canonicalPrice(value: string | number | undefined): string | null {
  if (value === undefined || value === null) return null;
  const text = typeof value === "number" ? String(value) : value.trim();
  if (!/^\d{1,14}(\.\d{1,12})?$/.test(text)) return null;
  return text;
}

/**
 * Pure response parser — fully unit-tested. Quotes whose tick time is older
 * than the freshness budget are emitted with `isStale` so the store can keep
 * them as "last known price" without ever letting them trigger an alert.
 */
export function parseGatewayResponse(
  payload: unknown,
  subscriptions: AssetSubscription[],
  receivedAt: Date,
): ParsedGateway | { error: string } {
  let ticks: GatewayTick[];
  let broker: string | undefined;
  if (Array.isArray(payload)) {
    ticks = payload;
  } else if (payload && typeof payload === "object") {
    const body = payload as GatewayPayload;
    if (body.ok === false) return { error: "gateway responded ok:false" };
    if (!Array.isArray(body.quotes)) return { error: "gateway payload missing quotes array" };
    ticks = body.quotes;
    broker = typeof body.broker === "string" ? body.broker : undefined;
  } else {
    return { error: "gateway payload is not an object or array" };
  }

  const byProviderSymbol = new Map(
    subscriptions.map((s) => [s.providerSymbol.toUpperCase(), s]),
  );

  const quotes: RawQuote[] = [];
  let skipped = 0;

  for (const tick of ticks) {
    if (!tick || typeof tick !== "object" || typeof tick.symbol !== "string") {
      skipped++;
      continue;
    }
    const subscription = byProviderSymbol.get(tick.symbol.toUpperCase());
    if (!subscription) {
      skipped++; // gateway serves instruments we do not track — ignore
      continue;
    }

    const price = canonicalPrice(tick.bid);
    if (!price) {
      skipped++;
      continue;
    }

    const providerTimestamp = parseTickTime(tick.time);
    if (!providerTimestamp) {
      skipped++;
      continue;
    }

    const ageSeconds = (receivedAt.getTime() - providerTimestamp.getTime()) / 1000;
    const agedOut = ageSeconds > env.MT5_MAX_TICK_AGE_SECONDS;
    quotes.push({
      symbol: subscription.symbol,
      price,
      provider: "MT5",
      sourceLabel: "",
      providerTimestamp,
      receivedAt,
      isStale: agedOut,
      ...(agedOut
        ? { staleReason: `gateway tick age ${Math.round(ageSeconds)}s exceeds ${env.MT5_MAX_TICK_AGE_SECONDS}s budget` }
        : {}),
    });
  }

  return { quotes, broker, skipped };
}

export class Mt5Provider implements MarketDataProvider {
  readonly name = "MT5" as const;
  readonly sourceLabel = "";
  readonly assets: AssetSubscription[];

  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private stopping = false;
  private lastBroker: string | undefined;
  private onQuote: ((quote: RawQuote) => void) | null = null;
  private onHealth: ((event: ProviderHealthEvent) => void) | null = null;

  constructor(assets: AssetSubscription[]) {
    this.assets = assets;
  }

  isRunning(): boolean {
    return this.running;
  }

  start(
    onQuote: (quote: RawQuote) => void,
    onHealth: (event: ProviderHealthEvent) => void,
  ): void {
    if (this.running) return;
    if (this.assets.length === 0) {
      log.warn("no active assets to subscribe to — MT5 polling disabled");
      return;
    }
    this.running = true;
    this.stopping = false;
    this.onQuote = onQuote;
    this.onHealth = onHealth;
    log.info("mt5 gateway polling started", {
      url: env.MT5_GATEWAY_URL,
      intervalMs: env.MT5_POLL_INTERVAL_MS,
      symbols: this.assets.map((a) => a.providerSymbol),
    });
    void this.poll();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private scheduleNext(): void {
    if (this.stopping) return;
    this.timer = setTimeout(() => void this.poll(), env.MT5_POLL_INTERVAL_MS);
  }

  private emitHealth(health: ProviderHealth, detail?: string): void {
    this.onHealth?.({ provider: "MT5", health, detail });
  }

  private async poll(): Promise<void> {
    if (this.stopping) return;

    const symbols = this.assets.map((a) => a.providerSymbol).join(",");
    const url = `${env.MT5_GATEWAY_URL.replace(/\/+$/, "")}/quotes?symbols=${encodeURIComponent(symbols)}`;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (env.MT5_GATEWAY_TOKEN) headers.Authorization = `Bearer ${env.MT5_GATEWAY_TOKEN}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), env.MT5_REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, { headers, signal: controller.signal });
      if (!response.ok) {
        log.warn("gateway http error", { status: response.status });
        this.emitHealth("error", `MT5 gateway HTTP ${response.status}`);
        return;
      }
      const payload = (await response.json().catch(() => null)) as unknown;
      const parsed = parseGatewayResponse(payload, this.assets, new Date());
      if ("error" in parsed) {
        log.warn("gateway payload rejected", { reason: parsed.error });
        this.emitHealth("error", `MT5 gateway: ${parsed.error}`);
        return;
      }

      if (parsed.skipped > 0) {
        log.debug("skipped gateway ticks", { skipped: parsed.skipped });
      }
      if (parsed.broker && parsed.broker !== this.lastBroker) {
        log.info("mt5 gateway broker", { broker: parsed.broker });
        this.lastBroker = parsed.broker;
      }

      if (parsed.quotes.length === 0) {
        this.emitHealth("error", "MT5 gateway returned no usable quotes");
        return;
      }

      for (const quote of parsed.quotes) {
        this.onQuote?.(quote);
      }

      const anyFresh = parsed.quotes.some((q) => !q.isStale);
      this.emitHealth(anyFresh ? "ok" : "stale");
    } catch (err) {
      const message = (err as Error).name === "AbortError"
        ? `MT5 gateway request timed out after ${env.MT5_REQUEST_TIMEOUT_MS}ms`
        : (err as Error).message;
      log.warn("gateway request failed", { err: message });
      this.emitHealth("error", `MT5 gateway unreachable: ${message}`);
    } finally {
      clearTimeout(timeout);
      this.scheduleNext();
    }
  }
}
