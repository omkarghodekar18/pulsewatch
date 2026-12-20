# PulseWatch — multi-user price alert platform

Production-ready price monitoring with mandatory-expiry alerts, repeated Telegram
reminders and a premium dark Next.js dashboard.

- **Gold (XAUUSD)** — live broker feed via the **MT5 Gateway**
- **Forex majors (EURUSD / GBPUSD / USDJPY / AUDUSD)** and **BTCUSD / ETHUSD** — same MT5 Gateway, one feed for everything
- **MT5 Gateway is the single source of truth** — no fallback provider, no
  hardcoded prices; when the gateway is down every UI explicitly shows a
  *Disconnected* state and alerts pause until the feed returns
- **Telegram as a first-class interface** — create, pause, stop and receive
  repeated notifications from the bot; the same backend services power the web
  dashboard and every bot command
- **Mandatory expiry** — every alert stops at its expiry, even after triggering
- **Reliability by design** — DB-backed scheduling, atomic conditional updates
  (no duplicate triggers or reminders across workers), stale-price protection,
  retry with exponential backoff, full event history

---

## 1. Architecture

```
┌────────────────────┐        ┌───────────────────────────────────────┐
│  Next.js 16 (port  │  REST  │  Service layer (src/server/modules)    │
│  3000: UI + /api)  │───────▶│  auth · assets · watchlist · alerts    │
└────────────────────┘        │  market-data · notifications · telegram│
        ▲                     └──────────────┬────────────────────────┘
        │ webhook                        read/write
        │ (Telegram Bot API)                  ▼
┌───────┴──────────┐             ┌──────────────────────┐
│  Telegram bot     │             │  PostgreSQL/Supabase  │
│  (api.telegram.org)            │  via Prisma ORM      │
└──────────────────┘             └──────────────────────┘
        ▲                                  ▲
        │ reminders + command replies       │ state + claims
┌───────┴──────────────────────────────────┴───────────────┐
│  Workers (embedded in the web server OR separate PM2 apps)│
│  market-data · alert-monitor · notifications · expiry    │
└───────────────────────────────────────────────────────────┘
```

Key decisions:

- **One shared backend for web + Telegram.** Bot commands call the exact same
  services (`alerts.service`, `watchlist.service`, …) as the REST API. There is
  no duplicated business logic anywhere.
- **Decimal-exact money math.** Prices are canonical decimal *strings* end to
  end. Every comparison runs on scaled `BigInt` integers
  (`src/server/lib/decimal.ts`) — JavaScript floats never make a financial
  decision.
- **Provider isolation.** Everything market-facing depends only on the
  `MarketDataProvider` interface; the single implementation is the
  `Mt5Provider` (HTTP polling of an MT5 Gateway bridge). There is no second
  live feed and no fallback — a disconnected gateway degrades visibly
  (Disconnected badges, paused alert evaluation), never silently.
- **Concurrency without infrastructure.** Triggering and notification claiming
  use conditional `UPDATE`s (`updateMany` with status guards) — the database row
  itself decides the winner, so multiple worker instances can never double-fire.
  No Redis/Kafka needed; PostgreSQL is the coordination layer.
- **Dev preview vs production.** In the sandbox the four workers run embedded
  in the Next.js server (`EMBEDDED_WORKERS=true`, started by
  `src/instrumentation.ts`). In production set `EMBEDDED_WORKERS=false` and run
  them as independent PM2 processes — same code, `npm run worker:all`.

## 2. Project structure

```
prisma/schema.prisma          # 13 models + Prisma-managed migrations
scripts/seed.ts              # seed supported assets (idempotent)
scripts/run-worker.ts        # standalone worker entry (PM2 target)
src/shared/                  # constants, DTOs, duration parsing (client+server)
src/server/
  config/env.ts              # zod-validated environment
  lib/                       # prisma, logger, errors, crypto, decimal, http, rate-limit
  modules/                   # auth, users, assets, watchlist, alerts,
                             # market-data, notifications, dashboard, telegram
  providers/mt5/             # the single MT5 Gateway client
  workers/                   # market-data, alert-monitor, notification, expiry
src/app/api/v1/…             # thin REST adapters (versioned)
src/app/(auth)/…             # login/register/reset
src/app/(dashboard)/…        # overview, markets, watchlist, alerts, settings, bot
src/features/…               # page-level feature components
src/components/…             # shadcn/ui primitives + app components
tests/unit/                  # decimal math, parser, MT5 payload, backoff
tests/integration/           # the 11 critical scenarios, against a real DB
deploy/                      # PM2 ecosystem file + nginx reference config
```

## 3. Data model (Prisma)

`users`, `sessions`, `password_reset_tokens`, `telegram_accounts`,
`telegram_link_tokens` (hashed, single-use), `telegram_update_logs` (unique
`update_id` → dedup), `assets`, `user_watchlists` (unique `user_id+asset_id`),
`latest_quotes` (DB-backed live price cache, one row per asset),
`price_snapshots` (history), `alerts`, `alert_events` (audit timeline),
`notification_attempts` (durable delivery outbox), `worker_heartbeats`,
`simulated_telegram_messages` (dev simulator only).

Indexes cover: active alerts by asset, expiry sweeps, triggered alerts due for
notification, user alert listings and latest price lookups.

## 4. Local development

Requirements: Node 20+, npm.

```bash
npm install
cp .env.example .env            # adjust DATABASE_URL + MT5_GATEWAY_URL
npx prisma migrate dev          # apply migrations
npm run db:seed                 # seed XAUUSD/forex/BTCUSD/ETHUSD (all MT5)
npm run dev                     # http://localhost:3000 (workers embedded)
```

Without a running MT5 Gateway the app starts normally and every instrument
shows a **Disconnected / No data** state — no prices are invented.

Verification suite:

```bash
npm run typecheck   # tsc --noEmit (strict mode)
npm run lint        # eslint
npm test            # 83 unit + integration tests (real SQLite test DB,
                    # real migrations; covers all 11 critical scenarios)
```

### Using the in-app Bot Simulator

Without a bot token the app runs in `TELEGRAM_MODE=simulator`: the **Bot
Simulator** page gives you a chat UI wired to the *real* update-processing
pipeline — generate a link token in Settings, `/link TOKEN`, then create and
control alerts exactly like on Telegram. Never available in production mode.

### Real Telegram bot

1. Create a bot with @BotFather → token.
2. Set in `.env`: `TELEGRAM_MODE=api`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET=<random>`.
3. Register the webhook once:
   ```bash
   curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
     -d "url=https://your-domain/api/v1/telegram/webhook" \
     -d "secret_token=$TELEGRAM_WEBHOOK_SECRET"
   ```
   (or `npm run telegram:set-webhook` style scripts can be added — the endpoint
   validates `X-Telegram-Bot-Api-Secret-Token` on every request).
4. Restart; users link accounts via Settings → *Generate linking token* → `/link TOKEN`.

## 5. Alert lifecycle

```
ACTIVE ──▶ TRIGGERED ──▶ (reminders every repeatIntervalSeconds)
   │            │
   ├─▶ PAUSED ──┤   pause: reminders + monitoring stop; resume restores the
   │            │   correct previous state with no duplicate triggers
   ├─▶ STOPPED      stop: reminders end permanently
   └─▶ EXPIRED      mandatory expiry: monitoring and reminders stop
```

- `ABOVE` triggers at `current >= target`; `BELOW` at `current <= target` (exact).
- The trigger transition is one conditional `UPDATE … WHERE status='ACTIVE'` —
  only the winning worker schedules the notification.
- After triggering, the reminder worker manages timing only; the market
  condition is never re-evaluated for that alert.
- Failed Telegram deliveries are logged as `FAILED` attempts, retried with
  backoff (15s → 30s → 60s → 120s → 300s) and never recorded as successful.

## 6. REST API (v1)

| Method | Path | Notes |
|---|---|---|
| POST | `/api/v1/auth/register` | rate-limited |
| POST | `/api/v1/auth/login` | rate-limited |
| POST | `/api/v1/auth/logout` | |
| GET/PATCH | `/api/v1/auth/me` | profile + preferences |
| POST | `/api/v1/auth/forgot-password` | no account enumeration |
| POST | `/api/v1/auth/reset-password` | single-use token, invalidates sessions |
| GET | `/api/v1/assets` | live quotes + per-user context |
| GET | `/api/v1/assets/:symbol/price` | price, provider, freshness |
| GET | `/api/v1/assets/:symbol/history` | real stored snapshots only |
| GET/POST | `/api/v1/watchlist` | |
| DELETE | `/api/v1/watchlist/:symbol?force=` | 409 + count when live alerts exist |
| GET/POST | `/api/v1/alerts` | filters, search, pagination |
| GET/DELETE | `/api/v1/alerts/:id` | detail + event history |
| PATCH | `/api/v1/alerts/:id/pause` · `/resume` · `/stop` | state-machine validated |
| POST | `/api/v1/telegram/link-token` | one-time, hashed, expiring |
| POST | `/api/v1/telegram/webhook` | secret-token verified, dedup |
| GET | `/api/v1/dashboard/overview` | aggregation for the dashboard |
| GET | `/api/v1/health` | DB + config checks for monitoring |

Consistent envelope: `{ "ok": true, "data": … }` /
`{ "ok": false, "error": { "code", "message", "details?" } }`.
Every authenticated endpoint derives the user from the session cookie — a
`user_id` in a request body is never trusted.

## 7. Production deployment (single EC2, PM2 + Nginx)

```bash
# 1. provision (Ubuntu example)
sudo apt update && sudo apt install -y nginx postgresql-16 certbot python3-certbot-nginx

# 2. app
git clone <repo> /opt/pulsewatch && cd /opt/pulsewatch
npm ci
cp .env.example .env   # set DATABASE_URL (Supabase), secrets, TELEGRAM_MODE=api …

# 3. database (Supabase PostgreSQL)
npx prisma migrate deploy
npm run db:seed

# 4. build + run via PM2
npm run build
pm2 start deploy/ecosystem.config.cjs    # web + 4 workers as separate processes
pm2 save && pm2 startup

# 5. nginx reverse proxy (reference: deploy/nginx.conf.example)
sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/pulsewatch
sudo ln -s /etc/nginx/sites-available/pulsewatch /etc/nginx/sites-enabled
sudo certbot --nginx -d your-domain.com
```

`deploy/ecosystem.config.cjs` starts five apps: `web` (`next start`) plus
`worker-market-data`, `worker-alerts`, `worker-notifications`, `worker-expiry`
(`tsx scripts/run-worker.ts --only=…`). Set `EMBEDDED_WORKERS=false` so the web
process does not duplicate the workers. Moving a worker to another server later
is just: copy env, `npm ci`, `pm2 start` that one app.

Backups: `pg_dump` on a cron (or Supabase automated backups). SQLite is for
local development only.

See [docs/SUPABASE.md](docs/SUPABASE.md) for the PostgreSQL switch-over notes.

## 8. Security summary

- scrypt password hashing (Node `crypto`), opaque session cookies (SHA-256
  hashed at rest, HttpOnly, SameSite=Lax, Secure in production)
- session-derived identity on every endpoint; strict per-user data isolation
  (verified by tests)
- one-time hashed Telegram link tokens; webhook verified via secret token;
  update dedup via unique `update_id`
- zod validation on every input; Prisma parameterized queries
- per-IP and per-chat rate limiting; structured logs with secret redaction;
  health endpoint; graceful shutdown
- no secrets in the repo (`.env` is git-ignored)

## 9. Testing the critical paths

`npm test` runs 83 tests, including integration coverage of all scenarios the
product spec calls critical:

1. an alert triggers only once
2. triggered alerts remind every minute
3. pausing stops reminders
4. resuming restores behavior without duplicate triggers
5. stopping permanently ends reminders
6. expiry stops monitoring and notifications
7. multiple workers cannot create duplicate triggers or notifications
8. stale prices never trigger alerts
9. one user's Telegram commands cannot modify another user's alerts
10. a Telegram update is not processed twice
11. failed Telegram delivery is retried without false success

## 10. Known limitations

- Email transport for password reset is pluggable but not wired; in
  non-production the one-time token can be returned in the API response
  (`DEV_EXPOSE_PASSWORD_RESET_TOKEN=true`) so the flow is completable locally.
- In-memory rate limiting is per API instance (fine for one EC2 behind Nginx;
  move to the database/Redis when running multiple API instances).
- The MT5 Gateway must be reachable from the app server; prices flow only
  while it is up. The gateway `bid` is the canonical price (MetaTrader
  convention) — ask is received but not persisted.
- Adding a new instrument = one seed row (`provider: "MT5"` +
  `providerSymbol` matching the gateway's instrument name).
