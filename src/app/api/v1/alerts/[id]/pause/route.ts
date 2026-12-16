import { ok, withApi } from "@/server/lib/http";
import { sessionUserFromRequest } from "@/server/modules/auth/auth.guard";
import { pauseAlert } from "@/server/modules/alerts/alerts.service";
import { toAlertDto } from "@/server/lib/dto";

/** PATCH /api/v1/alerts/:id/pause — stops reminders AND monitoring */
export const PATCH = withApi(async (req, ctx) => {
  const user = await sessionUserFromRequest(req);
  const { id } = await (ctx as { params: Promise<{ id: string }> }).params;
  const alert = await pauseAlert(user.id, id);
  return ok(toAlertDto(alert));
});
