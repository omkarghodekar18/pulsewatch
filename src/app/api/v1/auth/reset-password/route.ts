import { ok, readJson, withApi, enforceRateLimit } from "@/server/lib/http";
import { env } from "@/server/config/env";
import { resetPasswordSchema } from "@/server/modules/auth/auth.schemas";
import { resetPassword } from "@/server/modules/auth/auth.service";

/** POST /api/v1/auth/reset-password — consume the one-time token */
export const POST = withApi(async (req) => {
  enforceRateLimit(req, "auth:reset", env.AUTH_RATE_LIMIT_MAX);
  const body = await readJson(req, resetPasswordSchema);
  await resetPassword(body.token, body.password);
  return ok({ reset: true });
});
