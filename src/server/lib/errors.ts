/**
 * Application error types. Services throw these; the HTTP layer maps them to
 * consistent JSON error envelopes.
 */

export type ErrorCode =
  | "BAD_REQUEST"
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "UPSTREAM_ERROR"
  | "INTERNAL_ERROR";

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  UPSTREAM_ERROR: 502,
  INTERNAL_ERROR: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(
    code: ErrorCode,
    message: string,
    options?: { details?: unknown },
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.details = options?.details;
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError("BAD_REQUEST", message, { details });

export const validationError = (message: string, details?: unknown) =>
  new AppError("VALIDATION_ERROR", message, { details });

export const unauthorized = (message = "Authentication required") =>
  new AppError("UNAUTHORIZED", message);

export const forbidden = (message = "You do not have access to this resource") =>
  new AppError("FORBIDDEN", message);

export const notFound = (message = "Resource not found") =>
  new AppError("NOT_FOUND", message);

export const conflict = (message: string) => new AppError("CONFLICT", message);

export const rateLimited = (message = "Too many requests, slow down") =>
  new AppError("RATE_LIMITED", message);

export const upstreamError = (message: string) =>
  new AppError("UPSTREAM_ERROR", message);

export const internalError = (message = "Internal server error") =>
  new AppError("INTERNAL_ERROR", message);
