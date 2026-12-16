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
 * Coinbase Advanced Trade public market-data WebSocket.
 *
 * Endpoint: wss://advanced-trade-ws.coinbase.com (no auth for market data).
 * Channels: "ticker" (per product) + "heartbeats" (connection liveness).
 * Each channel requires its own subscribe message:
 *   {"type":"subscribe","product_ids":["BTC-USD"],"channel":"ticker"}
 *
 * Resilience: automatic reconnect with exponential backoff + jitter, heartbeat
 * watchdog (terminates dead connections), and full re-subscription after any
 * reconnect. Latest prices are tracked in memory and emitted per tick; the
 * worker persists snapshots on its own cadence (no per-tick DB writes).
 */

const log = logger.child({ module: "provider:coinbase" });

const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 60_000;

interface TickerEntry {
  product_id?: string;
  price?: string;
}

interface TickerEvent {
  type?: string;
  tickers?: TickerEntry[];
}

interface TickerMessage {
  type?: string;
  channel?: string;
  timestamp?: string;
  events?: TickerEvent[];
  message?: string;
  reason?: string;
}

export class CoinbaseProvider implements MarketDataProvider {
  readonly name = "COINBASE" as const;
  readonly sourceLabel = "";
  readonly assets: AssetSubscription[];

  private ws: WebSocket | null = null;
  private running = false;
  private reconnectAttempts = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private watchdogTimer: NodeJS.Timeout | null = null;
  private lastMessageAt = 0;
  private onQuote: ((quote: RawQuote) => void) | null = null;
  private onHealth: ((event: ProviderHealthEvent) => void) | null = null;
  private readonly byProductId = new Map<string, AssetSubscription>();

  constructor(assets: AssetSubscription[]) {
    this.assets = assets;
    for (const asset of assets) {
      this.byProductId.set(asset.providerSymbol, asset);
    }
  }

  start(
    onQuote: (quote: RawQuote) => void,
    onHealth: (event: ProviderHealthEvent) => void,
  ): void {
    if (this.running) return;
    this.running = true;
    this.onQuote = onQuote;
    this.onHealth = onHealth;
    this.connect();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.watchdogTimer) clearTimeout(this.watchdogTimer);
    this.reconnectTimer = null;
    this.watchdogTimer = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      try {
        ws.close(1000, "provider stopped");
      } catch {
        // already closing
      }
    }
  }

  isRunning(): boolean {
    return this.running;
  }

  private connect(): void {
    if (!this.running) return;

    try {
      const ws = new WebSocket(env.COINBASE_WS_URL);
      this.ws = ws;

      ws.addEventListener("open", () => {
        this.reconnectAttempts = 0;
        this.lastMessageAt = Date.now();
        log.info("connected", { url: env.COINBASE_WS_URL });
        this.onHealth?.({ provider: this.name, health: "ok" });

        // One subscribe message per channel (Coinbase requirement).
        const products = this.assets.map((a) => a.providerSymbol);
        ws.send(
          JSON.stringify({ type: "subscribe", product_ids: products, channel: "ticker" }),
        );
        ws.send(
          JSON.stringify({ type: "subscribe", product_ids: products, channel: "heartbeats" }),
        );

        this.startWatchdog();
      });

      ws.addEventListener("message", (event) => {
        this.lastMessageAt = Date.now();
        try {
          const data =
            typeof event.data === "string" ? event.data : Buffer.from(event.data as ArrayBuffer).toString("utf8");
          const msg = JSON.parse(data) as TickerMessage;
          this.handleMessage(msg);
        } catch (err) {
          log.warn("message parse failed", { err: (err as Error).message });
        }
      });

      ws.addEventListener("close", (event) => {
        if (!this.running) return;
        log.warn("connection closed", { code: (event as CloseEvent).code, wasClean: (event as CloseEvent).wasClean });
        this.handleDisconnect();
      });

      ws.addEventListener("error", () => {
        // close handler performs the reconnect bookkeeping
        log.warn("connection error");
      });
    } catch (err) {
      log.error("connect failed", { err: (err as Error).message });
      this.handleDisconnect();
    }
  }

  private handleMessage(msg: TickerMessage): void {
    if (msg.type === "error") {
      log.error("coinbase error message", { message: msg.message, reason: msg.reason });
      this.onHealth?.({
        provider: this.name,
        health: "stale",
        detail: `channel error: ${msg.reason ?? msg.message ?? "unknown"}`,
      });
      return;
    }

    if (msg.channel !== "ticker") {
      // subscriptions + heartbeats only refresh the connection watchdog
      return;
    }

    // Advanced Trade envelope: events[] → tickers[] (snapshot + updates).
    const providerTimestamp = msg.timestamp ? new Date(msg.timestamp) : new Date();
    const timestamp = Number.isFinite(providerTimestamp.getTime()) ? providerTimestamp : new Date();

    for (const event of msg.events ?? []) {
      for (const ticker of event.tickers ?? []) {
        const asset = ticker.product_id ? this.byProductId.get(ticker.product_id) : undefined;
        if (!asset) continue;

        const price = ticker.price ? canonicalPrice(ticker.price) : null;
        if (!price) continue; // updates without a price leave the last one intact

        this.onQuote?.({
          symbol: asset.symbol,
          price,
          provider: this.name,
          sourceLabel: this.sourceLabel,
          providerTimestamp: timestamp,
          receivedAt: new Date(),
          isStale: false,
        });
      }
    }
  }

  private startWatchdog(): void {
    if (this.watchdogTimer) clearTimeout(this.watchdogTimer);
    const timeoutMs = env.COINBASE_WS_HEARTBEAT_TIMEOUT_SECONDS * 1000;
    this.watchdogTimer = setInterval(() => {
      const idleFor = Date.now() - this.lastMessageAt;
      if (idleFor > timeoutMs) {
        log.warn("heartbeat watchdog fired — terminating idle connection", {
          idleForMs: idleFor,
        });
        this.onHealth?.({
          provider: this.name,
          health: "stale",
          detail: `no data for ${Math.round(idleFor / 1000)}s — reconnecting`,
        });
        try {
          this.ws?.close();
        } catch {
          // force-terminated below if close does not fire
        }
        // If close never fires (hung socket), force reconnect via timer.
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => this.handleDisconnect(), 3_000);
        if (this.reconnectTimer.unref) this.reconnectTimer.unref();
      }
    }, Math.min(timeoutMs / 2, 30_000));
    if (this.watchdogTimer.unref) this.watchdogTimer.unref();
  }

  private handleDisconnect(): void {
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    this.ws = null;
    if (!this.running) return;

    this.reconnectAttempts += 1;
    const backoff = Math.min(
      RECONNECT_BASE_MS * 2 ** (this.reconnectAttempts - 1),
      RECONNECT_MAX_MS,
    );
    const jittered = backoff + Math.random() * Math.min(backoff / 2, 5_000);
    log.warn("reconnecting", { attempt: this.reconnectAttempts, inMs: Math.round(jittered) });
    this.onHealth?.({
      provider: this.name,
      health: "stale",
      detail: `disconnected — reconnecting (attempt ${this.reconnectAttempts})`,
    });

    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.connect(), jittered);
    if (this.reconnectTimer.unref) this.reconnectTimer.unref();
  }
}
