import { ok, withApi } from "@/server/lib/http";
import { sessionUserFromRequest } from "@/server/modules/auth/auth.guard";
import { getAssetWithQuote } from "@/server/modules/assets/assets.service";

/**
 * GET /api/v1/assets/:symbol/price — current price, provider and freshness.
 * Symbol comes from the path; the user from the session.
 */
export const GET = withApi(async (req, ctx) => {
  const user = await sessionUserFromRequest(req);
  const { symbol } = await (ctx as { params: Promise<{ symbol: string }> }).params;
  const asset = await getAssetWithQuote(symbol, user.id);
  return ok(asset);
});
