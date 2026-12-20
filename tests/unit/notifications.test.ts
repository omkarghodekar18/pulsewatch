import { describe, expect, it } from "vitest";
import { backoffDelayMs } from "@/server/modules/notifications/notifications.service";
import { maxAgeSecondsFor } from "@/server/modules/market-data/price-store";
import { Mt5Provider } from "@/server/providers/mt5/mt5.provider";
import { env } from "@/server/config/env";

describe("notification retry backoff", () => {
  it("grows exponentially and caps at 300s", () => {
    expect(backoffDelayMs(0)).toBe(15_000);
    expect(backoffDelayMs(1)).toBe(30_000);
    expect(backoffDelayMs(2)).toBe(60_000);
    expect(backoffDelayMs(3)).toBe(120_000);
    expect(backoffDelayMs(4)).toBe(300_000);
    expect(backoffDelayMs(50)).toBe(300_000); // capped
  });
});

describe("freshness budgets", () => {
  it("uses the configured MT5 budget", () => {
    expect(maxAgeSecondsFor("MT5")).toBe(env.MT5_MAX_TICK_AGE_SECONDS);
  });

  it("keeps a conservative default for retired-provider rows so they can never look fresh", () => {
    expect(maxAgeSecondsFor("XAUS")).toBe(120);
    expect(maxAgeSecondsFor("COINBASE")).toBe(120);
    expect(maxAgeSecondsFor("unknown")).toBe(120);
  });
});

describe("provider construction", () => {
  it("carries its subscriptions and is not running before start", () => {
    const provider = new Mt5Provider([
      { symbol: "XAUUSD", providerSymbol: "XAUUSD", assetId: "a1" },
      { symbol: "EURUSD", providerSymbol: "EURUSD", assetId: "a2" },
    ]);
    expect(provider.name).toBe("MT5");
    expect(provider.sourceLabel).toBe("");
    expect(provider.assets).toHaveLength(2);
    expect(provider.isRunning()).toBe(false);
  });
});
