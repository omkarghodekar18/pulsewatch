import { prisma } from "@/server/lib/prisma";
import { logger } from "@/server/lib/logger";
import type { MarketDataProvider } from "./types";
import type { AssetSubscription } from "./types";
import { Mt5Provider } from "@/server/providers/mt5/mt5.provider";

/**
 * Provider registry — resolves active assets from the database and builds the
 * single MT5 Gateway provider that serves all of them. There is exactly one
 * live price pipeline in the application; no provider switching, no fallback.
 */

const log = logger.child({ module: "provider-registry" });

export async function buildProviders(): Promise<MarketDataProvider[]> {
  const assets = await prisma.asset.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: "asc" },
  });

  if (assets.length === 0) {
    log.warn("no active assets found — did you run the seed script?");
    return [];
  }

  const nonMt5 = assets.filter((asset) => asset.provider !== "MT5");
  if (nonMt5.length > 0) {
    log.warn("assets with non-MT5 providers found — re-run npm run db:seed", {
      symbols: nonMt5.map((a) => `${a.symbol}:${a.provider}`),
    });
  }

  const subscriptions: AssetSubscription[] = assets.map((asset) => ({
    symbol: asset.symbol,
    providerSymbol: asset.providerSymbol,
    assetId: asset.id,
  }));

  return [new Mt5Provider(subscriptions)];
}
