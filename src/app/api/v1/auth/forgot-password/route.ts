import { ok, readJson, withApi, enforceRateLimit, fail } from "@/server/lib/http";
import { env } from "@/server/config/env";
import { requestPasswordResetSchema } from "@/server/modules/auth/auth.schemas";
import { requestPasswordReset } from "@/server/modules/auth/auth.service";

/**
 * POST /api/v1/auth/forgot-password
 * Always answers 200 (no account enumeration). In local dev the one-time token
 * is returned in the response so the flow is completable without an email
 * transport (production: wire SMTP and keep DEV_EXPOSE…=false).
 */
export const POST = withApi(async (req) => {
  enforceRateLimit(req, "auth:forgot", env.AUTH_RATE_LIMIT_MAX);
  const body = await readJson(req, requestPasswordResetSchema);
  const { token } = await requestPasswordReset(body.email);

  if (token) {
    return ok({ sent: true, devToken: token, note: "Development mode: token shown directly." });
  }
  return ok({ sent: true });
});

export const GET = () => fail(405, "BAD_REQUEST", "Use POST for this endpoint");
