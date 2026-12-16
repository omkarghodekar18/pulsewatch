import { ok, readQuery, withApi } from "@/server/lib/http";
import { sessionUserFromRequest } from "@/server/modules/auth/auth.guard";
import { getAssetHistory } from "@/server/modules/assets/assets.service";
import { z } from "zod";

const querySchema = z.object({
  range: z.enum(["1h", "6h", "24h", "7d", "30d"]).optional(),
});

const RANGE_MS: Record<string, number> = {
  "1h": 3_600_000,
  "6h": 6 * 3_600_000,
  "24h": 24 * 3_600_000,
  "7d": 7 * 86_400_000,
  "30d": 30 * 86_400_000,
};

/**
 * GET /api/v1/assets/:symbol/history?range=24h
 * Returns ONLY real stored snapshots — never fabricated prices.
 */
export const GET = withApi(async (req, ctx) => {
  await sessionUserFromRequest(req);
  const { symbol } = await (ctx as { params: Promise<{ symbol: string }> }).params;
  const { range = "24h" } = readQuery(req, querySchema);
  const points = await getAssetHistory(symbol, RANGE_MS[range] ?? RANGE_MS["24h"]!);
  return ok({ symbol: symbol.toUpperCase(), range, points });
});
