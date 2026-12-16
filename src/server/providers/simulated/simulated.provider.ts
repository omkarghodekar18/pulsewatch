import { env } from "@/server/config/env";
import { logger } from "@/server/lib/logger";
import type {
  AssetSubscription,
  MarketDataProvider,
  ProviderHealthEvent,
  RawQuote,
} from "@/server/modules/market-data/types";

/**
 * DEV-ONLY simulated feed.
 *
 * Enabled exclusively by ENABLE_SIMULATED_PRICES=true (never in production):
 * lets a developer exercise the full alert lifecycle offline. Every quote it
 * emits is hard-labeled sourceLabel="SIMULATED" and the dashboard displays
 * that label — prices are never silently faked.
 *
 * Prices follow a seeded random walk around configurable base values.
 */

const log = logger.child({ module: "provider:simulated" });

const TICK_MS = 3_000;
const STEP_BPS = 8; // ±0.08% per tick
const DRIFT_LIMIT = 0.05; // stay within ±5% of the base price

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class SimulatedProvider implements MarketDataProvider {
  readonly name = "SIMULATED" as const;
  readonly sourceLabel = "SIMULATED";
  readonly assets: AssetSubscription[];

  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private onQuote: ((quote: RawQuote) => void) | null = null;
  private rand = mulberry32(20260101);
  private readonly drift = new Map<string, number>();

  constructor(assets: AssetSubscription[]) {
    this.assets = assets;
  }

  start(
    onQuote: (quote: RawQuote) => void,
    onHealth: (event: ProviderHealthEvent) => void,
  ): void {
    if (this.running) return;
    if (!env.ENABLE_SIMULATED_PRICES) {
      throw new Error("SimulatedProvider requires ENABLE_SIMULATED_PRICES=true");
    }
    this.running = true;
    this.onQuote = onQuote;
    log.warn("simulated market feed ENABLED — prices are not real", {
      symbols: this.assets.map((a) => a.symbol),
    });
    onHealth({ provider: this.name, health: "ok", detail: "simulated feed (dev)" });

    this.timer = setInterval(() => this.tick(), TICK_MS);
    if (this.timer.unref) this.timer.unref();
    this.tick();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  isRunning(): boolean {
    return this.running;
  }

  private tick(): void {
    const now = new Date();
    for (const asset of this.assets) {
      const base = Number(env.SIMULATED_BASE_PRICES[asset.symbol] ?? 100);
      const current = this.drift.get(asset.symbol) ?? 0;

      // bounded random walk around the base price
      const step = (this.rand() - 0.5) * 2 * (STEP_BPS / 10_000);
      const next = Math.max(-DRIFT_LIMIT, Math.min(DRIFT_LIMIT, current + step));
      this.drift.set(asset.symbol, next);

      const priceValue = base * (1 + next);
      // keep 2 decimals for realism; string form stays exact
      const price = priceValue.toFixed(2);

      this.onQuote?.({
        symbol: asset.symbol,
        price,
        provider: this.name,
        sourceLabel: this.sourceLabel,
        providerTimestamp: now,
        receivedAt: now,
        isStale: false,
      });
    }
  }
}
