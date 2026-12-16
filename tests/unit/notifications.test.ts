import { describe, expect, it } from "vitest";
import { backoffDelayMs } from "@/server/modules/notifications/notifications.service";
import { maxAgeSecondsFor } from "@/server/modules/market-data/price-store";
import { XausProvider } from "@/server/providers/xaus/xaus.provider";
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

describe("freshness budgets per provider", () => {
  it("uses configured budgets", () => {
    expect(maxAgeSecondsFor("XAUS")).toBe(env.XAUS_MAX_PRICE_AGE_SECONDS);
    expect(maxAgeSecondsFor("COINBASE")).toBe(env.COINBASE_MAX_TICK_AGE_SECONDS);
    expect(maxAgeSecondsFor("SIMULATED")).toBe(120);
  });
});

describe("provider construction", () => {
  it("XAUS provider serves exactly one asset", () => {
    expect(
      () =>
        new XausProvider([
          { symbol: "XAUUSD", providerSymbol: "xau", assetId: "a1" },
          { symbol: "XAUUSD", providerSymbol: "xau", assetId: "a2" },
        ]),
    ).toThrow(/exactly one asset/);
  });
});
