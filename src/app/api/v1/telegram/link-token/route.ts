import { ok, withApi, enforceRateLimit } from "@/server/lib/http";
import { sessionUserFromRequest } from "@/server/modules/auth/auth.guard";
import { createLinkToken } from "@/server/modules/telegram/telegram-linking.service";
import { env } from "@/server/config/env";

/**
 * POST /api/v1/telegram/link-token
 * Generates a ONE-TIME, expiring linking token. The raw token is returned
 * exactly once (only its SHA-256 hash is stored) — send it to the bot as
 * /link TOKEN before it expires.
 */
export const POST = withApi(async (req) => {
  const user = await sessionUserFromRequest(req);
  enforceRateLimit(req, "telegram:link-token", 10);
  const { token, expiresAt } = await createLinkToken(user.id);
  return ok({
    token,
    expiresAt: expiresAt.toISOString(),
    ttlMinutes: env.LINK_TOKEN_TTL_MINUTES,
    instructions: `Send this to the Telegram bot: /link ${token}`,
  });
});
