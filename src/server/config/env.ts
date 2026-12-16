import { z } from "zod";

/**
 * Central environment configuration. Validated once at module load with
 * sensible, documented defaults. Never import process.env directly anywhere
 * else in the codebase.
 */

const boolean = (def: boolean) =>
  z
    .enum(["true", "false"])
    .optional()
    .transform((v) => (v === undefined ? def : v === "true"));

const int = (def: number, min?: number, max?: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? def : Number(v)))
    .refine((v) => Number.isFinite(v), "must be a number")
    .transform((v) => {
      if (min !== undefined && v < min) return min;
      if (max !== undefined && v > max) return max;
      return v;
    });

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  // App
  APP_NAME: z.string().default("PulseWatch"),

  // Database (Supabase PostgreSQL in production; SQLite locally)
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  // Sessions / auth
  SESSION_COOKIE_NAME: z.string().default("pa_session"),
  SESSION_TTL_HOURS: int(24 * 30, 1, 24 * 365),
  SESSION_COOKIE_SECURE: boolean(false), // true behind HTTPS in production
  PASSWORD_RESET_TTL_MINUTES: int(60, 5, 24 * 60),
  LINK_TOKEN_TTL_MINUTES: int(30, 5, 24 * 60),
  /** Expose password-reset tokens in API responses (local dev convenience only;
   *  never honored in production). */
  DEV_EXPOSE_PASSWORD_RESET_TOKEN: boolean(false),

  // Rate limiting (in-memory sliding window; per instance)
  RATE_LIMIT_WINDOW_MS: int(60_000, 1_000),
  RATE_LIMIT_MAX: int(300, 1),
  AUTH_RATE_LIMIT_MAX: int(10, 1),

  // XAUS gold provider
  XAUS_BASE_URL: z.string().url().default("https://xaus.com"),
  XAUS_POLL_INTERVAL_MS: int(60_000, 10_000, 600_000),
  XAUS_MAX_PRICE_AGE_SECONDS: int(180, 30, 3_600),

  // Coinbase market data
  COINBASE_WS_URL: z.string().url().default("wss://advanced-trade-ws.coinbase.com"),
  COINBASE_PRODUCTS: z
    .string()
    .default("BTC-USD,ETH-USD")
    .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean)),
  COINBASE_MAX_TICK_AGE_SECONDS: int(300, 30, 3_600),
  COINBASE_WS_HEARTBEAT_TIMEOUT_SECONDS: int(60, 15, 600),

  // Market data storage
  SNAPSHOT_INTERVAL_MS: int(60_000, 10_000, 3_600_000),

  // Workers
  EMBEDDED_WORKERS: boolean(true), // false when workers run as separate PM2 processes
  ALERT_MONITOR_INTERVAL_MS: int(10_000, 1_000, 600_000),
  NOTIFICATION_WORKER_INTERVAL_MS: int(5_000, 1_000, 600_000),
  EXPIRY_WORKER_INTERVAL_MS: int(30_000, 1_000, 3_600_000),
  /** How far the notification worker pushes next_notification_at forward while
   * claiming an alert, blocking a second worker from double-sending. */
  NOTIFICATION_CLAIM_WINDOW_SECONDS: int(120, 30, 600),

  // Telegram
  TELEGRAM_MODE: z.enum(["api", "simulator", "disabled"]).optional(),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional(),
  TELEGRAM_API_BASE: z.string().url().default("https://api.telegram.org"),
  TELEGRAM_SEND_TIMEOUT_MS: int(10_000, 1_000, 60_000),

  // Dev-only simulated market feed (never enabled in production)
  ENABLE_SIMULATED_PRICES: boolean(false),
  SIMULATED_BASE_PRICES: z
    .string()
    .default("XAUUSD=3650,BTCUSD=97000,ETHUSD=3450")
    .transform((v) => {
      const out: Record<string, string> = {};
      for (const pair of v.split(",")) {
        const [k, price] = pair.split("=").map((s) => s?.trim());
        if (k && price) out[k] = price;
      }
      return out;
    }),

  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("\n");
  throw new Error(`Invalid environment configuration:\n${issues}`);
}

const rawEnv = parsed.data as z.infer<typeof schema>;

// TELEGRAM_MODE defaulting: explicit wins; otherwise api when a bot token is
// configured, simulator otherwise (local dev / preview).
const telegramMode =
  rawEnv.TELEGRAM_MODE ??
  (rawEnv.TELEGRAM_BOT_TOKEN ? "api" : "simulator");

if (telegramMode === "api" && !rawEnv.TELEGRAM_BOT_TOKEN) {
  throw new Error(
    "TELEGRAM_MODE=api requires TELEGRAM_BOT_TOKEN to be configured",
  );
}

export const env = {
  ...rawEnv,
  TELEGRAM_MODE: telegramMode as "api" | "simulator" | "disabled",
  isProd: rawEnv.NODE_ENV === "production",
  isTest: rawEnv.NODE_ENV === "test",
} as const;

export type Env = typeof env;
