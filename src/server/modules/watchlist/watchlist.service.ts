import { prisma } from "@/server/lib/prisma";
import { badRequest, conflict, notFound } from "@/server/lib/errors";
import { logger } from "@/server/lib/logger";

/**
 * Watchlist service — per-user asset selections. Removing an asset never
 * touches its alerts; callers warn the user when active alerts exist.
 */

const log = logger.child({ module: "watchlist" });

export async function listWatchlist(userId: string) {
  const items = await prisma.userWatchlist.findMany({
    where: { userId },
    include: { asset: { include: { latestQuote: true } } },
    orderBy: { createdAt: "desc" },
  });
  return items.filter((item) => item.asset.isActive);
}

export async function addAssetToWatchlist(userId: string, symbol: string): Promise<void> {
  const asset = await prisma.asset.findUnique({ where: { symbol: symbol.toUpperCase() } });
  if (!asset || !asset.isActive) {
    throw badRequest(`Unsupported asset "${symbol}"`);
  }

  const existing = await prisma.userWatchlist.findUnique({
    where: { userId_assetId: { userId, assetId: asset.id } },
  });
  if (existing) {
    throw conflict("This asset is already on your watchlist");
  }

  await prisma.userWatchlist.create({ data: { userId, assetId: asset.id } });
  log.info("asset added to watchlist", { userId, symbol });
}

export interface RemoveWatchlistResult {
  removed: boolean;
  activeAlerts: number;
}

/**
 * Remove an asset. If the user still has live alerts on it and `force` is
 * false, nothing is deleted — the API answers 409 with the alert count so the
 * UI can ask for confirmation. With force=true the alerts survive untouched.
 */
export async function removeAssetFromWatchlist(
  userId: string,
  symbol: string,
  force: boolean,
): Promise<RemoveWatchlistResult> {
  const asset = await prisma.asset.findUnique({ where: { symbol: symbol.toUpperCase() } });
  if (!asset) throw notFound("Asset not found");

  const entry = await prisma.userWatchlist.findUnique({
    where: { userId_assetId: { userId, assetId: asset.id } },
  });
  if (!entry) throw notFound("This asset is not on your watchlist");

  const activeAlerts = await prisma.alert.count({
    where: { userId, assetId: asset.id, status: { in: ["ACTIVE", "TRIGGERED", "PAUSED"] } },
  });

  if (activeAlerts > 0 && !force) {
    return { removed: false, activeAlerts };
  }

  await prisma.userWatchlist.delete({ where: { id: entry.id } });
  log.info("asset removed from watchlist", { userId, symbol, keptAlerts: activeAlerts });
  return { removed: true, activeAlerts };
}
