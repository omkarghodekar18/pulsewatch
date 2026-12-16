import { prisma } from "@/server/lib/prisma";
import { badRequest, notFound } from "@/server/lib/errors";
import { percentChange } from "@/server/lib/decimal";
import type { AssetWithQuoteDto, PricePoint, QuoteDto } from "@/shared/types";

/**
 * Assets + market data reads for the REST API. Market data is global per
 * asset — one feed, shared by every user; the service only decorates it with
 * per-user watchlist/alert context.
 */

/** Percentage change vs the snapshot closest to 24h ago — only when it exists. */
async function changePercentFor(assetId: string): Promise<string | null> {
  const cutoff = new Date(Date.now() - 20 * 3_600_000);
  const reference = await prisma.priceSnapshot.findFirst({
    where: { assetId, createdAt: { lte: cutoff }, isStale: false },
    orderBy: { createdAt: "desc" },
  });
  if (!reference) return null;

  const current = await prisma.latestQuote.findUnique({ where: { assetId } });
  if (!current || current.isStale || current.health !== "ok") return null;

  return percentChange(reference.price, current.price);
}

async function decorate(
  asset: {
    id: string;
    symbol: string;
    name: string;
    baseCurrency: string;
    quoteCurrency: string;
    provider: string;
    isActive: boolean;
    sortOrder: number;
    latestQuote: {
      price: string;
      provider: string;
      sourceLabel: string;
      providerTimestamp: Date;
      receivedAt: Date;
      isStale: boolean;
      health: string;
      lastError: string | null;
    } | null;
  },
  userId?: string,
): Promise<AssetWithQuoteDto> {
  const [inWatchlist, activeAlertCount, changePercent] = await Promise.all([
    userId
      ? prisma.userWatchlist
          .findUnique({ where: { userId_assetId: { userId, assetId: asset.id } } })
          .then((r) => r !== null)
      : Promise.resolve(false),
    userId
      ? prisma.alert.count({
          where: { userId, assetId: asset.id, status: { in: ["ACTIVE", "TRIGGERED", "PAUSED"] } },
        })
      : Promise.resolve(0),
    changePercentFor(asset.id),
  ]);

  let quote: QuoteDto | null = null;
  if (asset.latestQuote) {
    quote = {
      price: asset.latestQuote.price,
      provider: asset.latestQuote.provider,
      sourceLabel: asset.latestQuote.sourceLabel,
      providerTimestamp: asset.latestQuote.providerTimestamp.toISOString(),
      receivedAt: asset.latestQuote.receivedAt.toISOString(),
      isStale: asset.latestQuote.isStale || asset.latestQuote.health !== "ok",
      health: (asset.latestQuote.health as QuoteDto["health"]) ?? "ok",
      lastError: asset.latestQuote.lastError,
      changePercent,
    };
  }

  return {
    id: asset.id,
    symbol: asset.symbol,
    name: asset.name,
    baseCurrency: asset.baseCurrency,
    quoteCurrency: asset.quoteCurrency,
    provider: asset.provider,
    isActive: asset.isActive,
    sortOrder: asset.sortOrder,
    quote,
    inWatchlist,
    activeAlertCount,
  };
}

export async function listAssets(userId?: string): Promise<AssetWithQuoteDto[]> {
  const assets = await prisma.asset.findMany({
    where: { isActive: true },
    include: { latestQuote: true },
    orderBy: { sortOrder: "asc" },
  });
  return Promise.all(assets.map((asset) => decorate(asset, userId)));
}

export async function getAssetWithQuote(
  symbol: string,
  userId?: string,
): Promise<AssetWithQuoteDto> {
  const asset = await prisma.asset.findUnique({
    where: { symbol: symbol.toUpperCase() },
    include: { latestQuote: true },
  });
  if (!asset || !asset.isActive) throw notFound("Asset not found");
  return decorate(asset, userId);
}

export type { PricePoint };

/** Snapshot history for charts — real stored data only, never fabricated. */
export async function getAssetHistory(symbol: string, sinceMs: number): Promise<PricePoint[]> {
  const asset = await prisma.asset.findUnique({ where: { symbol: symbol.toUpperCase() } });
  if (!asset) throw badRequest(`Unknown asset "${symbol}"`);

  const snapshots = await prisma.priceSnapshot.findMany({
    where: { assetId: asset.id, createdAt: { gte: new Date(Date.now() - sinceMs) } },
    orderBy: { createdAt: "asc" },
    take: 720,
  });

  return snapshots.map((snapshot) => ({
    t: snapshot.createdAt.toISOString(),
    price: snapshot.price,
    providerTimestamp: snapshot.providerTimestamp.toISOString(),
  }));
}
