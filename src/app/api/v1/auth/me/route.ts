import { ok, readJson, withApi } from "@/server/lib/http";
import { sessionUserFromRequest } from "@/server/modules/auth/auth.guard";
import { updatePreferencesSchema } from "@/server/modules/auth/auth.schemas";
import { updatePreferences } from "@/server/modules/auth/auth.service";
import { toUserDto } from "@/server/lib/dto";

/** GET /api/v1/auth/me */
export const GET = withApi(async (req) => {
  const user = await sessionUserFromRequest(req);
  return ok(toUserDto(user));
});

/** PATCH /api/v1/auth/me — profile + notification preferences */
export const PATCH = withApi(async (req) => {
  const user = await sessionUserFromRequest(req);
  const patch = await readJson(req, updatePreferencesSchema);
  const updated = await updatePreferences(user.id, patch);
  return ok(toUserDto(updated));
});
