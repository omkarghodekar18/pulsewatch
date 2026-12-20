import { env } from "@/server/config/env";
import { prisma } from "@/server/lib/prisma";
import { logger } from "@/server/lib/logger";
import type { RawQuote, ProviderHealth, ProviderName } from "./types";
// ProviderName is used below to guarantee only the MT5 pipeline can write
// provider-level health.

/**
 * Price store — the DB-backed bridge between market-data workers and every
 * reader (alert monitor, REST API, dashboard). Prices are written as exact
 * decimal strings; freshness is enforced both at write time (provider flags)
 * and at read time (age re-check), so a dead feed can never trigger an alert.
 */

const log = logger.child({ module: "price-store" });

/** Freshness budget — quotes older than this are stale, regardless of source. */
export function maxAgeSecondsFor(provider: string): number {
  if (provider === "MT5") return env.MT5_MAX_TICK_AGE_SECONDS;
  // Legacy rows written by retired providers (XAUS/COINBASE) keep a
  // conservative default so they can never masquerade as fresh.
  return 120;
}

export interface AcceptResult {
  accepted: boolean;
  isStale: boolean;
  reason?: string;
}

/**
 * Validate + persist an incoming quote:
 *  - price must parse as an exact decimal,
 *  - provider timestamp must be sane (not in the future beyond clock skew),
 *  - staleness = provider-reported flags OR age over the provider budget.
 *
 * Stale quotes are stored (the dashboard still shows "last known price") but
 * flagged so no alert ever evaluates against them.
 */
export async function acceptQuote(raw: RawQuote): Promise<AcceptResult> {
  const asset = await prisma.asset.findUnique({ where: { symbol: raw.symbol } });
  if (!asset || !asset.isActive) {
    return { accepted: false, isStale: false, reason: "unknown or inactive asset" };
  }

  if (!/^\d{1,14}(\.\d{1,12})?$/.test(raw.price)) {
    return { accepted: false, isStale: false, reason: `invalid price format: ${raw.price}` };
  }

  const ageMs = Date.now() - raw.providerTimestamp.getTime();
  if (ageMs < -120_000) {
    return { accepted: false, isStale: false, reason: "provider timestamp implausibly in the future" };
  }

  const budgetMs = maxAgeSecondsFor(raw.provider) * 1000;
  const agedOut = ageMs > budgetMs;
  const isStale = raw.isStale || agedOut;
  const staleReason = raw.isStale
    ? (raw.staleReason ?? "provider reported stale data")
    : agedOut
      ? `quote age ${Math.round(ageMs / 1000)}s exceeds ${maxAgeSecondsFor(raw.provider)}s budget`
      : undefined;

  const health: ProviderHealth = isStale ? "stale" : "ok";

  await prisma.latestQuote.upsert({
    where: { assetId: asset.id },
    create: {
      assetId: asset.id,
      price: raw.price,
      provider: raw.provider,
      sourceLabel: raw.sourceLabel,
      providerTimestamp: raw.providerTimestamp,
      receivedAt: raw.receivedAt,
      isStale,
      health,
      lastError: staleReason ?? null,
    },
    update: {
      price: raw.price,
      provider: raw.provider,
      sourceLabel: raw.sourceLabel,
      providerTimestamp: raw.providerTimestamp,
      receivedAt: raw.receivedAt,
      isStale,
      health,
      lastError: staleReason ?? null,
    },
  });

  log.debug("quote accepted", {
    symbol: raw.symbol,
    price: raw.price,
    provider: raw.provider,
    stale: isStale,
  });

  return { accepted: true, isStale, reason: staleReason };
}

/**
 * Periodic snapshot for charts/history. Skips when the price is unchanged and
 * the last snapshot is recent (keeps the table small — we do not persist every
 * tick).
 */
export async function recordSnapshot(symbol: string): Promise<void> {
  const quote = await prisma.latestQuote.findFirst({
    where: { asset: { symbol } },
    include: { asset: true },
  });
  if (!quote || quote.health === "error") return;

  const last = await prisma.priceSnapshot.findFirst({
    where: { assetId: quote.assetId },
    orderBy: { createdAt: "desc" },
  });

  const unchanged = last?.price === quote.price;
  const recent = last ? Date.now() - last.createdAt.getTime() < 5 * 60_000 : false;
  if (unchanged && recent) return;

  await prisma.priceSnapshot.create({
    data: {
      assetId: quote.assetId,
      price: quote.price,
      provider: quote.provider,
      sourceLabel: quote.sourceLabel,
      providerTimestamp: quote.providerTimestamp,
      receivedAt: quote.receivedAt,
      isStale: quote.isStale,
    },
  });
}

/** Reflect provider-level failures (fetch error, WS down) in latest quotes. */
export async function markProviderHealth(
  provider: ProviderName,
  health: ProviderHealth,
  detail?: string,
): Promise<void> {
  const assets = await prisma.asset.findMany({ where: { provider, isActive: true } });
  for (const asset of assets) {
    await prisma.latestQuote.updateMany({
      where: { assetId: asset.id },
      data: { health, lastError: detail ?? null },
    });
  }
}

export interface FreshQuote {
  assetId: string;
  symbol: string;
  price: string;
  provider: string;
  sourceLabel: string;
  providerTimestamp: Date;
  receivedAt: Date;
}

/**
 * Resolve the current usable (fresh, healthy) quote for an asset.
 * Returns null when the price is stale, unhealthy or missing — the alert
 * monitor must treat that as "do not evaluate".
 */
export async function getFreshQuote(assetId: string): Promise<FreshQuote | null> {
  const quote = await prisma.latestQuote.findUnique({ where: { assetId } });
  if (!quote) return null;
  if (quote.isStale || quote.health !== "ok") return null;

  const budgetMs = maxAgeSecondsFor(quote.provider) * 1000;
  if (Date.now() - quote.providerTimestamp.getTime() > budgetMs) return null;

  return {
    assetId: quote.assetId,
    symbol: "",
    price: quote.price,
    provider: quote.provider,
    sourceLabel: quote.sourceLabel,
    providerTimestamp: quote.providerTimestamp,
    receivedAt: quote.receivedAt,
  };
}

/** All fresh quotes keyed by assetId (single query for the monitor worker). */
export async function getFreshQuotesByAsset(): Promise<Map<string, FreshQuote>> {
  const quotes = await prisma.latestQuote.findMany({ include: { asset: true } });
  const out = new Map<string, FreshQuote>();
  for (const quote of quotes) {
    if (quote.isStale || quote.health !== "ok") continue;
    const budgetMs = maxAgeSecondsFor(quote.provider) * 1000;
    if (Date.now() - quote.providerTimestamp.getTime() > budgetMs) continue;
    out.set(quote.assetId, {
      assetId: quote.assetId,
      symbol: quote.asset.symbol,
      price: quote.price,
      provider: quote.provider,
      sourceLabel: quote.sourceLabel,
      providerTimestamp: quote.providerTimestamp,
      receivedAt: quote.receivedAt,
    });
  }
  return out;
}
