/**
 * Market data provider contracts. The rest of the application only ever sees
 * the `MarketDataProvider` interface and normalized `RawQuote` values — it
 * never imports a concrete provider.
 *
 * The MT5 Gateway is the single source of truth: `ProviderName` exists to keep
 * quotes traceable to their source in the database (latestQuote.provider /
 * priceSnapshot.provider), never to allow a second live feed.
 */

export type ProviderName = "MT5";
export type ProviderHealth = "ok" | "stale" | "error";

/**
 * A normalized price update emitted by any provider.
 * `price` is a canonical decimal string — never a float.
 */
export interface RawQuote {
  /** Platform symbol, e.g. XAUUSD. */
  symbol: string;
  price: string;
  provider: ProviderName;
  /** Always "" for the real MT5 feed. */
  sourceLabel: string;
  /** Price time as reported by the provider. */
  providerTimestamp: Date;
  /** Local receive time. */
  receivedAt: Date;
  /** Provider-reported staleness (e.g. gateway tick older than the budget). */
  isStale: boolean;
  staleReason?: string;
}

export interface ProviderHealthEvent {
  provider: ProviderName;
  health: ProviderHealth;
  detail?: string;
}

export interface AssetSubscription {
  /** Platform symbol, e.g. XAUUSD. */
  symbol: string;
  /** MT5-native instrument name as served by the gateway (usually identical). */
  providerSymbol: string;
  assetId: string;
}

/**
 * Long-lived price source. Polling providers emit on their schedule; streaming
 * providers emit on ticks. Implementations must:
 *  - never emit invalid/unparseable prices,
 *  - reconnect/retry automatically,
 *  - be idempotent about start/stop.
 */
export interface MarketDataProvider {
  readonly name: ProviderName;
  readonly sourceLabel: string;
  readonly assets: AssetSubscription[];
  start(onQuote: (quote: RawQuote) => void, onHealth: (event: ProviderHealthEvent) => void): void;
  stop(): Promise<void>;
  isRunning(): boolean;
}
