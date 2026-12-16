import { env } from "@/server/config/env";
import { fail, ok, withApi, enforceRateLimit } from "@/server/lib/http";
import { logger } from "@/server/lib/logger";
import { safeEqual } from "@/server/lib/crypto";
import { processTelegramUpdate, type TelegramUpdate } from "@/server/modules/telegram/telegram-update.service";

const log = logger.child({ module: "telegram-webhook" });

/**
 * POST /api/v1/telegram/webhook
 *
 * Security:
 *  - requests must carry the X-Telegram-Bot-Api-Secret-Token header set via
 *    setWebhook (TELEGRAM_WEBHOOK_SECRET) — anything else is 403
 *  - update ids are deduplicated through a unique-constrained log, so
 *    Telegram retries never double-process a command
 *  - per-IP rate limit for abusive traffic
 *
 * Always answers 200 for valid, processed updates (Telegram re-sends on 5xx,
 * and dedup keeps retries harmless).
 */
export const POST = withApi(async (req) => {
  enforceRateLimit(req, "telegram:webhook", 600);

  if (!env.TELEGRAM_WEBHOOK_SECRET) {
    return fail(503, "SERVICE_UNAVAILABLE", "Telegram webhook is not configured");
  }

  const secret = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!secret || !safeEqual(secret, env.TELEGRAM_WEBHOOK_SECRET)) {
    log.warn("webhook rejected: bad secret token");
    return fail(403, "FORBIDDEN", "Invalid webhook secret");
  }

  let update: TelegramUpdate;
  try {
    update = (await req.json()) as TelegramUpdate;
  } catch {
    return fail(400, "BAD_REQUEST", "Invalid Telegram update payload");
  }

  if (typeof update.update_id !== "number") {
    return fail(400, "BAD_REQUEST", "Missing update_id");
  }

  const { processed } = await processTelegramUpdate(update);
  return ok({ received: true, processed });
});
