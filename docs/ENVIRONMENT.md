# Environment variables

Every variable is validated at boot by `src/server/config/env.ts` (zod) with
the defaults below. Secrets never live in the repository.

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | — (**required**) | SQLite file (`file:/…/custom.db`) locally; Supabase PostgreSQL URI in production |
| `NODE_ENV` | `development` | `production` disables dev conveniences |
| `APP_NAME` | `PulseWatch` | Display name |
| `LOG_LEVEL` | `info` | `debug` \| `info` \| `warn` \| `error` (structured JSON logs) |
| `SESSION_COOKIE_NAME` | `pa_session` | Cookie used for the web session |
| `SESSION_TTL_HOURS` | `720` | Session lifetime (30 days) |
| `SESSION_COOKIE_SECURE` | `false` | Set `true` behind HTTPS in production |
| `PASSWORD_RESET_TTL_MINUTES` | `60` | One-time reset token lifetime |
| `LINK_TOKEN_TTL_MINUTES` | `30` | Telegram linking token lifetime |
| `DEV_EXPOSE_PASSWORD_RESET_TOKEN` | `false` | Dev only: return the reset token in the API response (never honored in production) |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Sliding-window size for the in-memory limiter |
| `RATE_LIMIT_MAX` | `300` | General per-IP request budget per window |
| `AUTH_RATE_LIMIT_MAX` | `10` | Per-IP budget for login/register/reset |
| `MT5_GATEWAY_URL` | `http://localhost:8085` | **MT5 Gateway base URL** — the single source of truth for all live prices (gold, forex, crypto). No fallback provider exists |
| `MT5_GATEWAY_TOKEN` | — | Optional Bearer token sent as `Authorization: Bearer …` to the gateway |
| `MT5_POLL_INTERVAL_MS` | `10000` | How often the gateway `/quotes` endpoint is polled |
| `MT5_REQUEST_TIMEOUT_MS` | `5000` | Per-request abort timeout |
| `MT5_MAX_TICK_AGE_SECONDS` | `30` | Older ticks are flagged stale → never trigger alerts, shown as not-live |
| `SNAPSHOT_INTERVAL_MS` | `60000` | How often latest prices are persisted as history rows |
| `EMBEDDED_WORKERS` | `true` | `false` when workers run as separate PM2 processes |
| `ALERT_MONITOR_INTERVAL_MS` | `10000` | Alert evaluation cadence |
| `NOTIFICATION_WORKER_INTERVAL_MS` | `5000` | Reminder delivery cadence |
| `EXPIRY_WORKER_INTERVAL_MS` | `30000` | Expiry sweep cadence |
| `NOTIFICATION_CLAIM_WINDOW_SECONDS` | `120` | Claim hold for cross-worker send protection |
| `TELEGRAM_MODE` | auto: `api` when a token exists, else `simulator` | `api` \| `simulator` \| `disabled` |
| `TELEGRAM_BOT_TOKEN` | — | Required when `TELEGRAM_MODE=api` |
| `TELEGRAM_WEBHOOK_SECRET` | — | `setWebhook` secret; verified via `X-Telegram-Bot-Api-Secret-Token` |
| `TELEGRAM_API_BASE` | `https://api.telegram.org` | Bot API base URL |
| `TELEGRAM_SEND_TIMEOUT_MS` | `10000` | Per-call send timeout |
