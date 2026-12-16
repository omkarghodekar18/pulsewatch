import { ok, readJson, readQuery, readPagination, withApi, enforceRateLimit } from "@/server/lib/http";
import { sessionUserFromRequest } from "@/server/modules/auth/auth.guard";
import { createAlertSchema, listAlertsQuerySchema } from "@/server/modules/alerts/alert.schemas";
import { createAlert, listAlerts } from "@/server/modules/alerts/alerts.service";
import { toAlertDto } from "@/server/lib/dto";

/** GET /api/v1/alerts?status=&asset=&q=&page=&pageSize= */
export const GET = withApi(async (req) => {
  const user = await sessionUserFromRequest(req);
  const query = readQuery(req, listAlertsQuerySchema);
  const pagination = readPagination(req, query.pageSize ?? 10);
  const { items, total } = await listAlerts(user.id, query, {
    page: query.page ?? pagination.page,
    pageSize: pagination.pageSize,
  });
  return ok({
    items: items.map(toAlertDto),
    total,
    page: query.page ?? pagination.page,
    pageSize: pagination.pageSize,
  });
});

/** POST /api/v1/alerts — create with mandatory expiry (validated both ends) */
export const POST = withApi(async (req) => {
  const user = await sessionUserFromRequest(req);
  enforceRateLimit(req, "alerts:create", 60);
  const body = await readJson(req, createAlertSchema);
  const alert = await createAlert(user.id, body, { via: "web" });
  return ok(toAlertDto(alert));
});
