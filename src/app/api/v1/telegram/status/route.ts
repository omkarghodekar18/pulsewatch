import { ok, withApi } from "@/server/lib/http";
import { sessionUserFromRequest } from "@/server/modules/auth/auth.guard";
import { getTelegramStatus } from "@/server/modules/telegram/telegram-linking.service";
import { env } from "@/server/config/env";

/** GET /api/v1/telegram/status — link state for the Settings page */
export const GET = withApi(async (req) => {
  const user = await sessionUserFromRequest(req);
  const status = await getTelegramStatus(user.id);
  return ok({
    mode: env.TELEGRAM_MODE,
    linked: status.linked,
    telegramUsername: status.telegramUsername,
    telegramChatId: status.telegramChatId,
    linkedAt: status.linkedAt ? status.linkedAt.toISOString() : null,
  });
});
