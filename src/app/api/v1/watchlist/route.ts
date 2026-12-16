import { z } from "zod";
import { ok, readJson, withApi, enforceRateLimit } from "@/server/lib/http";
import { sessionUserFromRequest } from "@/server/modules/auth/auth.guard";
import { listWatchlist, addAssetToWatchlist } from "@/server/modules/watchlist/watchlist.service";
import { listAssets } from "@/server/modules/assets/assets.service";

const bodySchema = z.object({
  symbol: z.string().trim().min(1, "Symbol is required").max(10),
});

/** GET /api/v1/watchlist — the user's assets with live quotes */
export const GET = withApi(async (req) => {
  const user = await sessionUserFromRequest(req);
  const items = await listWatchlist(user.id);
  if (items.length === 0) return ok([]);

  // Decorate with quotes + active alert counts (shared per-asset market data).
  const assets = await listAssets(user.id);
  const bySymbol = new Map(assets.map((asset) => [asset.symbol, asset]));
  return ok(
    items
      .map((item) => bySymbol.get(item.asset.symbol))
      .filter((asset): asset is NonNullable<typeof asset> => Boolean(asset)),
  );
});

/** POST /api/v1/watchlist — add an asset */
export const POST = withApi(async (req) => {
  const user = await sessionUserFromRequest(req);
  enforceRateLimit(req, "watchlist:add", 60);
  const body = await readJson(req, bodySchema);
  await addAssetToWatchlist(user.id, body.symbol);
  return ok({ added: body.symbol.toUpperCase() });
});
