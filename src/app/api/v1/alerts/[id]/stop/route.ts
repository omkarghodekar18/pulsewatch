import { ok, withApi } from "@/server/lib/http";
import { sessionUserFromRequest } from "@/server/modules/auth/auth.guard";
import { stopAlert } from "@/server/modules/alerts/alerts.service";
import { toAlertDto } from "@/server/lib/dto";

/** PATCH /api/v1/alerts/:id/stop — permanently stops reminders */
export const PATCH = withApi(async (req, ctx) => {
  const user = await sessionUserFromRequest(req);
  const { id } = await (ctx as { params: Promise<{ id: string }> }).params;
  const alert = await stopAlert(user.id, id);
  return ok(toAlertDto(alert));
});
