import { env } from "@/server/config/env";
import { ok, readJson, withSessionCookie, withApi, enforceRateLimit } from "@/server/lib/http";
import { registerSchema } from "@/server/modules/auth/auth.schemas";
import { register } from "@/server/modules/auth/auth.service";
import { toUserDto } from "@/server/lib/dto";

/** POST /api/v1/auth/register */
export const POST = withApi(async (req) => {
  enforceRateLimit(req, "auth:register", env.AUTH_RATE_LIMIT_MAX);
  const body = await readJson(req, registerSchema);
  const { user, sessionToken } = await register(body);
  return withSessionCookie(ok(toUserDto(user)), sessionToken, env.SESSION_TTL_HOURS * 3600);
});
