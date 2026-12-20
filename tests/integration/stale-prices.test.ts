import { beforeEach, describe, expect, it } from "vitest";
import { cleanDatabase, createTestUser, seedQuote } from "../helpers/db";
import { prisma } from "@/server/lib/prisma";
import { acceptQuote, getFreshQuotesByAsset } from "@/server/modules/market-data/price-store";
import type { RawQuote } from "@/server/modules/market-data/types";
import { evaluateActiveAlerts } from "@/server/modules/alerts/alert.engine";
import { createAlert } from "@/server/modules/alerts/alerts.service";

const futureDate = (ms: number) => new Date(Date.now() + ms);

function quote(overrides: Partial<RawQuote> & { symbol: string; price: string }): RawQuote {
  const now = new Date();
  return {
    provider: "MT5",
    sourceLabel: "",
    providerTimestamp: now,
    receivedAt: now,
    isStale: false,
    ...overrides,
  };
}

describe("price acceptance + freshness", () => {
  beforeEach(async () => {
    await cleanDatabase();
  });

  it("accepts fresh quotes and stores exact decimal strings", async () => {
    const result = await acceptQuote(quote({ symbol: "XAUUSD", price: "3637.909912" }));
    expect(result.accepted).toBe(true);
    expect(result.isStale).toBe(false);

    const stored = await prisma.latestQuote.findFirst({ where: { asset: { symbol: "XAUUSD" } } });
    expect(stored!.price).toBe("3637.909912");
  });

  it("rejects invalid prices and implausible timestamps", async () => {
    const invalidPrice = await acceptQuote(quote({ symbol: "XAUUSD", price: "3637.90.9" }));
    expect(invalidPrice.accepted).toBe(false);

    const negative = await acceptQuote(quote({ symbol: "XAUUSD", price: "-100" }));
    expect(negative.accepted).toBe(false);

    const future = await acceptQuote(
      quote({
        symbol: "XAUUSD",
        price: "100",
        providerTimestamp: new Date(Date.now() + 10 * 60_000),
      }),
    );
    expect(future.accepted).toBe(false);

    const unknownAsset = await acceptQuote(quote({ symbol: "SOLUSD", price: "100" }));
    expect(unknownAsset.accepted).toBe(false);
  });

  it("marks quotes stale by age and provider flag (scenario 8)", async () => {
    // older than the MT5 freshness budget (30s default)
    const aged = await acceptQuote(
      quote({
        symbol: "XAUUSD",
        price: "3600",
        providerTimestamp: new Date(Date.now() - 600_000),
      }),
    );
    expect(aged.accepted).toBe(true);
    expect(aged.isStale).toBe(true);

    const flagged = await acceptQuote(
      quote({ symbol: "BTCUSD", price: "97000", provider: "MT5", isStale: true, staleReason: "gateway tick older than freshness budget" }),
    );
    expect(flagged.accepted).toBe(true);
    expect(flagged.isStale).toBe(true);
  });

  it("getFreshQuotesByAsset excludes stale, unhealthy and aged-out quotes", async () => {
    await acceptQuote(quote({ symbol: "XAUUSD", price: "3600", providerTimestamp: new Date(Date.now() - 600_000) }));
    await acceptQuote(quote({ symbol: "BTCUSD", price: "97000", provider: "MT5" }));

    const gold = await prisma.asset.findUniqueOrThrow({ where: { symbol: "XAUUSD" } });
    await prisma.latestQuote.update({
      where: { assetId: gold.id },
      data: { health: "error", lastError: "fetch failed" },
    });

    const fresh = await getFreshQuotesByAsset();
    expect(fresh.size).toBe(1); // only BTCUSD qualifies
    expect(fresh.has(gold.id)).toBe(false);
  });

  it("a stale price never triggers an alert (scenario 8)", async () => {
    const { userId } = await createTestUser("stale@test.dev");
    await acceptQuote(
      quote({
        symbol: "XAUUSD",
        price: "3199.50",
        providerTimestamp: new Date(Date.now() - 600_000), // 10 minutes old
      }),
    );

    await createAlert(
      userId,
      { assetSymbol: "XAUUSD", condition: "BELOW", targetPrice: "3200", expiryAt: futureDate(2 * 3_600_000) },
      { via: "web" },
    );

    const stats = await evaluateActiveAlerts();
    expect(stats.freshAssets).toBe(0);
    expect(stats.evaluated).toBe(0);
    expect(stats.triggered).toBe(0);
  });

  it("provider outage marks health error and blocks evaluation until recovery", async () => {
    const { userId } = await createTestUser("outage@test.dev");
    await seedQuote("XAUUSD", "3199.50");

    await createAlert(
      userId,
      { assetSymbol: "XAUUSD", condition: "BELOW", targetPrice: "3200", expiryAt: futureDate(2 * 3_600_000) },
      { via: "web" },
    );

    // outage: provider health goes error
    const gold = await prisma.asset.findUniqueOrThrow({ where: { symbol: "XAUUSD" } });
    await prisma.latestQuote.update({
      where: { assetId: gold.id },
      data: { health: "error", lastError: "MT5 gateway request failed: HTTP 503" },
    });

    const duringOutage = await evaluateActiveAlerts();
    expect(duringOutage.triggered).toBe(0);

    // recovery: fresh data returns, the alert triggers on the next pass
    await seedQuote("XAUUSD", "3199.50");
    const recovered = await evaluateActiveAlerts();
    expect(recovered.triggered).toBe(1);
  });
});
