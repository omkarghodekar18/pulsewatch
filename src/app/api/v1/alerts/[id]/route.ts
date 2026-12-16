import { ok, withApi } from "@/server/lib/http";
import { sessionUserFromRequest } from "@/server/modules/auth/auth.guard";
import { getAlert, getAlertEvents, deleteAlert } from "@/server/modules/alerts/alerts.service";
import { toAlertDto, toAlertEventDto } from "@/server/lib/dto";

/** GET /api/v1/alerts/:id — details + event history */
export const GET = withApi(async (req, ctx) => {
  const user = await sessionUserFromRequest(req);
  const { id } = await (ctx as { params: Promise<{ id: string }> }).params;
  const alert = await getAlert(user.id, id);
  const events = await getAlertEvents(user.id, id);
  return ok({ ...toAlertDto(alert), events: events.map(toAlertEventDto) });
});

/** DELETE /api/v1/alerts/:id */
export const DELETE = withApi(async (req, ctx) => {
  const user = await sessionUserFromRequest(req);
  const { id } = await (ctx as { params: Promise<{ id: string }> }).params;
  await deleteAlert(user.id, id);
  return ok({ deleted: id });
});
