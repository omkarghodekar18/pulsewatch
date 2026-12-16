import { ok, withApi } from "@/server/lib/http";
import { sessionUserFromRequest } from "@/server/modules/auth/auth.guard";
import { listAssets } from "@/server/modules/assets/assets.service";

/** GET /api/v1/assets — supported assets with live quotes + user context */
export const GET = withApi(async (req) => {
  const user = await sessionUserFromRequest(req);
  const assets = await listAssets(user.id);
  return ok(assets);
});
