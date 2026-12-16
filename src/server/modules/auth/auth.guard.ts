import { env } from "@/server/config/env";
import { getCookie } from "@/server/lib/http";
import { requireUser } from "./auth.service";
import type { User } from "@prisma/client";

/**
 * HTTP session guard — reads the opaque session cookie from the raw Request
 * and resolves the authenticated user. User identity is NEVER accepted from
 * request bodies or query parameters anywhere in the platform.
 */

export function sessionTokenFromRequest(req: Request): string | null {
  return getCookie(req, env.SESSION_COOKIE_NAME);
}

export function sessionUserFromRequest(req: Request): Promise<User> {
  return requireUser(sessionTokenFromRequest(req));
}

export function optionalSessionUser(req: Request): Promise<User | null> {
  return requireUser(sessionTokenFromRequest(req)).catch(() => null);
}
