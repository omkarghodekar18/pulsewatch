import { describe, expect, it } from "vitest";
import { parseGatewayResponse } from "@/server/providers/mt5/mt5.provider";
import type { AssetSubscription } from "@/server/modules/market-data/types";
import { env } from "@/server/config/env";

/**
 * MT5 Gateway payload validation — the parser must reject anything that is not
 * an exact, attributable price and never turn a bad payload into a quote.
 */

const SUBS: AssetSubscription[] = [
  { symbol: "XAUUSD", providerSymbol: "XAUUSD", assetId: "a1" },
  { symbol: "BTCUSD", providerSymbol: "BTCUSD", assetId: "a2" },
  { symbol: "EURUSD", providerSymbol: "EURUSD", assetId: "a3" },
];

const receivedAt = new Date("2026-12-21T09:30:12.345Z");

describe("MT5 gateway payload parsing", () => {
  it("parses the canonical wrapper payload into normalized quotes", () => {
    const payload = {
      ok: true,
      broker: "ICMarketsSC-Live",
      quotes: [
        { symbol: "XAUUSD", bid: "3624.35", ask: "3624.59", time: "2026-12-21T09:30:12.000Z" },
        { symbol: "BTCUSD", bid: 97000.5, ask: 97000.8, time: "2026-12-21T09:30:11.500Z" },
      ],
    };
    const parsed = parseGatewayResponse(payload, SUBS, receivedAt);
    expect("error" in parsed).toBe(false);
    if ("error" in parsed) return;
    expect(parsed.broker).toBe("ICMarketsSC-Live");
    expect(parsed.quotes).toHaveLength(2);

    const gold = parsed.quotes[0];
    expect(gold.symbol).toBe("XAUUSD");
    expect(gold.price).toBe("3624.35");
    expect(gold.provider).toBe("MT5");
    expect(gold.sourceLabel).toBe("");
    expect(gold.isStale).toBe(false);

    // numeric bid → canonical string, never a float
    expect(parsed.quotes[1].price).toBe("97000.5");
  });

  it("accepts a bare top-level array", () => {
    const parsed = parseGatewayResponse(
      [{ symbol: "EURUSD", bid: "1.0852", time: "2026-12-21T09:30:10.000Z" }],
      SUBS,
      receivedAt,
    );
    expect("error" in parsed).toBe(false);
    if ("error" in parsed) return;
    expect(parsed.quotes[0].price).toBe("1.0852");
  });

  it("accepts epoch-seconds and epoch-milliseconds timestamps", () => {
    const isoMs = receivedAt.getTime();
    const isoS = Math.floor(receivedAt.getTime() / 1000);
    const parsed = parseGatewayResponse(
      [
        { symbol: "XAUUSD", bid: "3600", time: isoS },
        { symbol: "BTCUSD", bid: "97000", time: isoMs },
      ],
      SUBS,
      receivedAt,
    );
    expect("error" in parsed).toBe(false);
    if ("error" in parsed) return;
    expect(parsed.quotes[0].providerTimestamp.getTime()).toBe(isoS * 1000);
    expect(parsed.quotes[1].providerTimestamp.getTime()).toBe(isoMs);
  });

  it("flags ticks older than the freshness budget as stale", () => {
    const oldTime = new Date(receivedAt.getTime() - (env.MT5_MAX_TICK_AGE_SECONDS + 60) * 1000);
    const parsed = parseGatewayResponse(
      [{ symbol: "XAUUSD", bid: "3600", time: oldTime.toISOString() }],
      SUBS,
      receivedAt,
    );
    expect("error" in parsed).toBe(false);
    if ("error" in parsed) return;
    expect(parsed.quotes[0].isStale).toBe(true);
    expect(parsed.quotes[0].staleReason).toContain("exceeds");
  });

  it("rejects invalid prices, unknown symbols, malformed rows and ok:false", () => {
    const parsed = parseGatewayResponse(
      [
        { symbol: "XAUUSD", bid: "3624.35.9", time: receivedAt.toISOString() }, // invalid decimal
        { symbol: "XAUUSD", bid: "", time: receivedAt.toISOString() }, // empty bid
        { symbol: "SOLUSD", bid: "100", time: receivedAt.toISOString() }, // not tracked
        { symbol: "BTCUSD", bid: "97000", time: "not-a-date" }, // unusable time
        { symbol: "EURUSD", time: receivedAt.toISOString() }, // missing bid
        { bid: "1.08", time: receivedAt.toISOString() }, // missing symbol
      ],
      SUBS,
      receivedAt,
    );
    expect("error" in parsed).toBe(false);
    if ("error" in parsed) return;
    expect(parsed.quotes).toHaveLength(0);
    expect(parsed.skipped).toBe(6);

    expect(parseGatewayResponse({ ok: false }, SUBS, receivedAt)).toHaveProperty("error");
    expect(parseGatewayResponse({ ok: true }, SUBS, receivedAt)).toHaveProperty("error");
    expect(parseGatewayResponse("junk", SUBS, receivedAt)).toHaveProperty("error");
  });

  it("never lets a negative or zero-decimal price through", () => {
    const parsed = parseGatewayResponse(
      [
        { symbol: "XAUUSD", bid: "-3600", time: receivedAt.toISOString() },
        { symbol: "BTCUSD", bid: "0.0.1", time: receivedAt.toISOString() },
      ],
      SUBS,
      receivedAt,
    );
    expect("error" in parsed).toBe(false);
    if ("error" in parsed) return;
    expect(parsed.quotes).toHaveLength(0);
    expect(parsed.skipped).toBe(2);
  });
});
