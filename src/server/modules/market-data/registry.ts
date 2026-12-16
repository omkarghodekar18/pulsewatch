import { env } from "@/server/config/env";
import { prisma } from "@/server/lib/prisma";
import { logger } from "@/server/lib/logger";
import type { MarketDataProvider } from "./types";
import type { AssetSubscription } from "./types";
import { XausProvider } from "@/server/providers/xaus/xaus.provider";
import { CoinbaseProvider } from "@/server/providers/coinbase/coinbase.provider";
import { SimulatedProvider } from "@/server/providers/simulated/simulated.provider";

/**
 * Provider registry — resolves active assets from the database and builds the
 * provider set. When ENABLE_SIMULATED_PRICES=true, ALL assets are served by
 * the (clearly labeled) simulated feed so offline development never mixes
 * real and fake prices.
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

  const subscriptions: AssetSubscription[] = assets.map((asset) => ({
    symbol: asset.symbol,
    providerSymbol: asset.providerSymbol,
    assetId: asset.id,
  }));

  if (env.ENABLE_SIMULATED_PRICES) {
    log.warn("ENABLE_SIMULATED_PRICES=true — every asset uses the simulated dev feed");
    return [new SimulatedProvider(subscriptions)];
  }

  const providers: MarketDataProvider[] = [];

  const xausAssets = subscriptions.filter((s) => {
    const asset = assets.find((a) => a.id === s.assetId)!;
    return asset.provider === "XAUS";
  });
  if (xausAssets.length > 0) {
    providers.push(new XausProvider(xausAssets));
  }

  const coinbaseAssets = subscriptions.filter((s) => {
    const asset = assets.find((a) => a.id === s.assetId)!;
    return asset.provider === "COINBASE" && env.COINBASE_PRODUCTS.includes(s.providerSymbol);
  });
  if (coinbaseAssets.length > 0) {
    providers.push(new CoinbaseProvider(coinbaseAssets));
  }

  return providers;
}
