import { env } from "@/server/config/env";

/**
 * Minimal structured logger. JSON lines to stdout/stderr so PM2/nginx logs are
 * machine-parseable. Sensitive keys are redacted defensively.
 */

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;
export type LogLevel = keyof typeof LEVELS;
export type LogFields = Record<string, unknown>;

const REDACT = /password|secret|token|cookie|authorization|api[-_]?key/i;

function redact(fields: LogFields): LogFields {
  const out: LogFields = {};
  for (const [key, value] of Object.entries(fields)) {
    out[key] = REDACT.test(key) ? "[redacted]" : value;
  }
  return out;
}

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  child(bindings: LogFields): Logger;
}

function write(
  level: LogLevel,
  bindings: LogFields,
  message: string,
  fields?: LogFields,
) {
  if (LEVELS[level] < LEVELS[env.LOG_LEVEL]) return;
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    msg: message,
    ...redact(bindings),
    ...(fields ? redact(fields) : {}),
  });
  if (LEVELS[level] >= LEVELS.warn) {
    process.stderr.write(line + "\n");
  } else {
    process.stdout.write(line + "\n");
  }
}

export function createLogger(bindings: LogFields = {}): Logger {
  return {
    debug: (m, f) => write("debug", bindings, m, f),
    info: (m, f) => write("info", bindings, m, f),
    warn: (m, f) => write("warn", bindings, m, f),
    error: (m, f) => write("error", bindings, m, f),
    child: (extra) => createLogger({ ...bindings, ...extra }),
  };
}

export const logger = createLogger();
