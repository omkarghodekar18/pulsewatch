import { env } from "@/server/config/env";
import { logger } from "@/server/lib/logger";
import { canonicalPrice } from "@/server/lib/decimal";
import type {
  AssetSubscription,
  MarketDataProvider,
  ProviderHealthEvent,
  RawQuote,
} from "@/server/modules/market-data/types";

/**
 * XAUS — XAU/USD indicative spot price (https://xaus.com/api).
 *
 * GET /api/v1/spot, free & keyless. Fields we validate:
 *   spot_usd_oz      the price (extracted from raw JSON text to keep full
 *                    decimal precision — never through a JS float)
 *   price_as_of      provider-side price timestamp (ISO)
 *   data_state.status "fresh" | anything else → treat as stale
 *   data_state.age_seconds
 *   stale            provider-level staleness flag
 *   updated_at       provider's own last-update time
 *
 * NOTE: this is an indicative spot-market reference price, NOT a
 * broker-executable quote (not Exness/IC Markets/Pepperstone). The provider
 * module is deliberately isolated so a broker feed can replace it later.
 */

const log = logger.child({ module: "provider:xaus" });

interface XausParsed {
  price: string;
  priceAsOf: Date;
  updatedAt: Date;
  stale: boolean;
  status: string;
  ageSeconds: number | null;
}

export class XausProvider implements MarketDataProvider {
  readonly name = "XAUS" as const;
  readonly sourceLabel = "";
  readonly assets: AssetSubscription[];

  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private onQuote: ((quote: RawQuote) => void) | null = null;
  private onHealth: ((event: ProviderHealthEvent) => void) | null = null;

  constructor(assets: AssetSubscription[]) {
    if (assets.length !== 1) {
      throw new Error("XausProvider serves exactly one asset (XAUUSD)");
    }
    this.assets = assets;
  }

  start(
    onQuote: (quote: RawQuote) => void,
    onHealth: (event: ProviderHealthEvent) => void,
  ): void {
    if (this.running) return;
    this.running = true;
    this.onQuote = onQuote;
    this.onHealth = onHealth;

    const poll = () => {
      this.fetchOnce()
        .catch((err) => {
          log.error("fetch failed", { err: err.message });
          this.onHealth?.({
            provider: this.name,
            health: "error",
            detail: `XAUS request failed: ${err.message}`,
          });
        })
        .finally(() => {
          if (this.running) {
            this.timer = setTimeout(poll, env.XAUS_POLL_INTERVAL_MS);
            if (this.timer.unref) this.timer.unref();
          }
        });
    };

    poll();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  isRunning(): boolean {
    return this.running;
  }

  /**
   * Fetch and validate one spot reading. Exposed separately for tests.
   */
  async fetchOnce(): Promise<void> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(`${env.XAUS_BASE_URL}/api/v1/spot`, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const text = await response.text();
      const parsed = XausProvider.parseSpotResponse(text);
      if (!parsed) {
        throw new Error("unparseable/invalid spot payload");
      }

      const asset = this.assets[0]!;
      const stale =
        parsed.stale || parsed.status !== "fresh" || parsed.priceAsOf.getTime() === 0;

      this.onHealth?.({
        provider: this.name,
        health: stale ? "stale" : "ok",
        detail: stale
          ? `data_state.status=${parsed.status} stale=${parsed.stale}`
          : undefined,
      });

      this.onQuote?.({
        symbol: asset.symbol,
        price: parsed.price,
        provider: this.name,
        sourceLabel: this.sourceLabel,
        providerTimestamp: parsed.priceAsOf,
        receivedAt: new Date(),
        isStale: stale,
        staleReason: stale
          ? `XAUS data_state.status=${parsed.status}, stale flag=${parsed.stale}`
          : undefined,
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Parse the raw response TEXT. The price is regex-extracted so the exact
   * decimal representation from the wire ("3637.909912") is preserved
   * instead of round-tripping through a JavaScript float.
   */
  static parseSpotResponse(text: string): XausParsed | null {
    if (!text || text.length > 500_000) return null;

    const priceMatch = /"spot_usd_oz"\s*:\s*([0-9]+(?:\.[0-9]+)?)/.exec(text);
    const price = priceMatch ? canonicalPrice(priceMatch[1]!) : null;
    if (!price) return null;

    const priceAsOfMatch = /"price_as_of"\s*:\s*"([^"]+)"/.exec(text);
    const updatedAtMatch = /"updated_at"\s*:\s*"([^"]+)"/.exec(text);
    const statusMatch = /"data_state"\s*:\s*\{[^}]*?"status"\s*:\s*"([^"]*)"/.exec(text);
    const ageMatch = /"data_state"\s*:\s*\{[^}]*?"age_seconds"\s*:\s*([0-9]+)/.exec(text);
    const staleMatch = /"stale"\s*:\s*(true|false)/.exec(text);

    const priceAsOf = priceAsOfMatch ? new Date(priceAsOfMatch[1]!) : null;
    const updatedAt = updatedAtMatch ? new Date(updatedAtMatch[1]!) : null;
    if (!priceAsOf || Number.isNaN(priceAsOf.getTime())) return null;
    if (!updatedAt || Number.isNaN(updatedAt.getTime())) return null;

    return {
      price,
      priceAsOf,
      updatedAt,
      stale: staleMatch ? staleMatch[1] === "true" : true,
      status: statusMatch ? statusMatch[1]! : "unknown",
      ageSeconds: ageMatch ? Number(ageMatch[1]) : null,
    };
  }
}
