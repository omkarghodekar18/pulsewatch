import { ok, withoutSession, withApi } from "@/server/lib/http";
import { sessionTokenFromRequest } from "@/server/modules/auth/auth.guard";
import { logout } from "@/server/modules/auth/auth.service";

/** POST /api/v1/auth/logout */
export const POST = withApi(async (req) => {
  await logout(sessionTokenFromRequest(req));
  return withoutSession(ok({ loggedOut: true }));
});
