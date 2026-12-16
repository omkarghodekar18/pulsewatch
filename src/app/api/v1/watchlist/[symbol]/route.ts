import { ok, readQuery, fail, withApi, enforceRateLimit } from "@/server/lib/http";
import { sessionUserFromRequest } from "@/server/modules/auth/auth.guard";
import { removeAssetFromWatchlist } from "@/server/modules/watchlist/watchlist.service";
import { z } from "zod";

const querySchema = z.object({
  force: z.enum(["true", "false"]).optional(),
});

/**
 * DELETE /api/v1/watchlist/:symbol?force=false
 * Existing alerts are NEVER deleted with the watchlist entry. When live
 * alerts exist and force is not set, responds 409 + the count so the UI can
 * ask for confirmation.
 */
export const DELETE = withApi(async (req, ctx) => {
  const user = await sessionUserFromRequest(req);
  enforceRateLimit(req, "watchlist:remove", 60);
  const { symbol } = await (ctx as { params: Promise<{ symbol: string }> }).params;
  const { force } = readQuery(req, querySchema);

  const result = await removeAssetFromWatchlist(user.id, symbol, force === "true");

  if (!result.removed) {
    return fail(409, "CONFLICT", `${symbol.toUpperCase()} still has active alerts`, {
      activeAlerts: result.activeAlerts,
    });
  }
  return ok({ removed: symbol.toUpperCase(), alertsKept: result.activeAlerts });
});
