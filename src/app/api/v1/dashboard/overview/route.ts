import { ok, withApi } from "@/server/lib/http";
import { sessionUserFromRequest } from "@/server/modules/auth/auth.guard";
import { getOverview } from "@/server/modules/dashboard/dashboard.service";
import { getTelegramStatus } from "@/server/modules/telegram/telegram-linking.service";
import { env } from "@/server/config/env";

/** GET /api/v1/dashboard/overview */
export const GET = withApi(async (req) => {
  const user = await sessionUserFromRequest(req);
  const overview = await getOverview(user.id);
  const status = await getTelegramStatus(user.id);
  overview.telegram = {
    mode: env.TELEGRAM_MODE,
    linked: status.linked,
    telegramUsername: status.telegramUsername,
    linkedAt: status.linkedAt ? status.linkedAt.toISOString() : null,
  };
  return ok(overview);
});
