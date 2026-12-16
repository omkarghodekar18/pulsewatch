import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { AppError, badRequest, rateLimited, validationError } from "./errors";
import { rateLimit } from "./rate-limit";
import { env } from "@/server/config/env";
import { logger } from "./logger";

/**
 * HTTP layer toolkit shared by all /api/v1 route handlers: consistent JSON
 * envelopes, cookie handling, body validation, pagination and a central
 * error mapper. Route handlers stay thin; all business logic lives in
 * src/server/modules.
 */

export function ok<T>(data: T, init?: ResponseInit): Response {
  return NextResponse.json({ ok: true, data }, { status: 200, ...init });
}

export function fail(
  status: number,
  code: string,
  message: string,
  details?: unknown,
): Response {
  return NextResponse.json(
    { ok: false, error: { code, message, ...(details ? { details } : {}) } },
    { status },
  );
}

/** Central error → HTTP response mapping. */
export function errorToResponse(error: unknown): Response {
  if (error instanceof ZodError) {
    return fail(400, "VALIDATION_ERROR", "Invalid request data", {
      issues: error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    });
  }
  if (error instanceof AppError) {
    return fail(error.status, error.code, error.message, error.details);
  }
  const anyError = error as { code?: string; message?: string };
  if (anyError?.code === "P2002") {
    return fail(409, "CONFLICT", "This record already exists");
  }
  if (anyError?.code === "P2025") {
    return fail(404, "NOT_FOUND", "Resource not found");
  }
  logger.error("Unhandled API error", {
    err: anyError?.message ?? String(error),
    stack: (error as Error)?.stack,
  });
  return fail(500, "INTERNAL_ERROR", "Something went wrong on our side");
}

/** Wrap a route handler with the central error mapper. */
export function withApi<
  R extends unknown[],
  T extends (req: Request, ...rest: R) => Promise<Response>,
>(handler: T): T {
  return (async (req: Request, ...rest: R) => {
    try {
      return await handler(req, ...rest);
    } catch (error) {
      return errorToResponse(error);
    }
  }) as T;
}

/** Parse + validate a JSON body with a zod schema. Throws AppError(400). */
export async function readJson<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
  try {
    return schema.parse(body);
  } catch (error) {
    if (error instanceof ZodError) {
      throw validationError("Invalid request data", {
        issues: error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      });
    }
    throw error;
  }
}

export function readQuery<T>(req: Request, schema: ZodType<T>): T {
  const params = Object.fromEntries(new URL(req.url).searchParams.entries());
  try {
    return schema.parse(params);
  } catch (error) {
    if (error instanceof ZodError) {
      throw validationError("Invalid query parameters", {
        issues: error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      });
    }
    throw error;
  }
}

export interface Pagination {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
}

export function readPagination(req: Request, defaultPageSize = 10): Pagination {
  const url = new URL(req.url);
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
  const pageSize = Math.min(
    100,
    Math.max(1, Number(url.searchParams.get("pageSize") ?? defaultPageSize) || defaultPageSize),
  );
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

// ---------------------------------------------------------------------------
// Cookies (framework-agnostic so route handlers are unit-testable)
// ---------------------------------------------------------------------------

export function getCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return null;
}

export function sessionCookie(value: string, maxAgeSeconds: number): string {
  const attrs = [
    `${env.SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (env.SESSION_COOKIE_SECURE) attrs.push("Secure");
  return attrs.join("; ");
}

export function clearedSessionCookie(): string {
  const attrs = [
    `${env.SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (env.SESSION_COOKIE_SECURE) attrs.push("Secure");
  return attrs.join("; ");
}

export function withSessionCookie(res: Response, token: string, maxAgeSeconds: number): Response {
  const headers = new Headers(res.headers);
  headers.append("Set-Cookie", sessionCookie(token, maxAgeSeconds));
  return new Response(res.body, { status: res.status, headers });
}

export function withoutSession(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.append("Set-Cookie", clearedSessionCookie());
  return new Response(res.body, { status: res.status, headers });
}

// ---------------------------------------------------------------------------
// Rate limiting helpers
// ---------------------------------------------------------------------------

export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

/** Enforce a per-IP rate limit for a route; throws 429 when exceeded. */
export function enforceRateLimit(
  req: Request,
  scope: string,
  max = env.RATE_LIMIT_MAX,
  windowMs = env.RATE_LIMIT_WINDOW_MS,
): void {
  const result = rateLimit(`${scope}:${clientIp(req)}`, max, windowMs);
  if (!result.allowed) {
    throw rateLimited(
      `Too many requests. Try again in ${Math.ceil(result.retryAfterMs / 1000)}s.`,
    );
  }
}

/** Enforce a per-key rate limit (e.g. per Telegram chat id). */
export function enforceKeyRateLimit(
  scope: string,
  key: string,
  max: number,
  windowMs = env.RATE_LIMIT_WINDOW_MS,
): void {
  const result = rateLimit(`${scope}:${key}`, max, windowMs);
  if (!result.allowed) throw rateLimited();
}
