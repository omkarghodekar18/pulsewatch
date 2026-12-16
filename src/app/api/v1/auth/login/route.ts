import { env } from "@/server/config/env";
import { ok, readJson, withSessionCookie, withApi, enforceRateLimit } from "@/server/lib/http";
import { loginSchema } from "@/server/modules/auth/auth.schemas";
import { login } from "@/server/modules/auth/auth.service";
import { toUserDto } from "@/server/lib/dto";

/** POST /api/v1/auth/login */
export const POST = withApi(async (req) => {
  enforceRateLimit(req, "auth:login", env.AUTH_RATE_LIMIT_MAX);
  const body = await readJson(req, loginSchema);
  const { user, sessionToken } = await login(body.email, body.password);
  return withSessionCookie(ok(toUserDto(user)), sessionToken, env.SESSION_TTL_HOURS * 3600);
});
