import { ok, withApi } from "@/server/lib/http";
import { sessionUserFromRequest } from "@/server/modules/auth/auth.guard";
import { getTelegramStatus, unlinkTelegramAccount } from "@/server/modules/telegram/telegram-linking.service";
import { env } from "@/server/config/env";

/** POST /api/v1/telegram/unlink — disconnect the linked Telegram chat */
export const POST = withApi(async (req) => {
  const user = await sessionUserFromRequest(req);
  await unlinkTelegramAccount(user.id);
  const status = await getTelegramStatus(user.id);
  return ok({
    mode: env.TELEGRAM_MODE,
    linked: status.linked,
    telegramUsername: status.telegramUsername,
    linkedAt: null,
  });
});
