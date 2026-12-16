# Switching to Supabase PostgreSQL

The application layer is database-agnostic within Prisma's supported set. The
schema was developed against SQLite for the sandbox preview; Supabase
PostgreSQL is the production target and the switch is a small, explicit diff.

## Why the schema is portable by design

- **Prices are canonical decimal strings** ("3637.909912"), compared with
  scaled BigInt in src/server/lib/decimal.ts. This is stricter than mapping to
  JS floats and keeps exactness identical on both engines.
- **Enum-like columns** (status, condition, event_type, ...) are TEXT whose
  values are validated by zod schemas and explicit state-machine checks in the
  services. On PostgreSQL you can additionally convert them to native ENUMs
  and event_data to JSONB (see the optional step below) — the application does
  not depend on the column type.
- **JSON payloads** (alert_events.event_data) are stored as TEXT serialized
  with JSON.stringify and parsed defensively. Converting to JSONB needs no
  application change.

## Steps

1. **Point the connection string at Supabase** (Project -> Settings -> Database):

   DATABASE_URL="postgresql://postgres:<PASSWORD>@db.<PROJECT-REF>.supabase.co:5432/postgres"

   Prefer the connection pooler URI (port 6543) for serverless-style usage,
   or the direct connection for long-lived worker processes.

2. **Switch the Prisma datasource provider** in prisma/schema.prisma:

   datasource db {
     provider = "postgresql"
     url      = env("DATABASE_URL")
   }

3. **Regenerate + migrate** (fresh production database):

   npx prisma generate
   npx prisma migrate deploy    # uses the same migration folder

   For a fresh PostgreSQL database regenerate the baseline:

   rm -rf prisma/migrations
   npx prisma migrate dev --name init-postgres
   npm run db:seed

4. **(Optional, recommended) native types.** After the PostgreSQL baseline
   migration exists, you may add a follow-up migration converting:
   - alerts.status|condition, notification_attempts.status|kind,
     latest_quotes.health, worker_heartbeats.status -> native ENUMs
   - alert_events.event_data -> JSONB
   - price TEXT columns -> DECIMAL(24, 10) (read them as strings via
     Prisma.Decimal.toString(); comparisons already happen in BigInt)

5. **Indexes** - already declared on the schema (they carry over automatically);
   PostgreSQL additionally benefits from partial indexes on hot worker scans:

   CREATE INDEX alerts_active_by_asset ON alerts(asset_id) WHERE status = 'ACTIVE';
   CREATE INDEX alerts_due_notification ON alerts(next_notification_at)
     WHERE status = 'TRIGGERED';
   CREATE INDEX alerts_due_expiry ON alerts(expiry_at)
     WHERE status IN ('ACTIVE', 'TRIGGERED');

6. **SQLite-only runtime aid** - src/server/lib/prisma-wal.ts (WAL pragma) is a
   no-op for PostgreSQL and can stay or be deleted.

## Migrating existing SQLite data (if needed)

  pgloader db/custom.db postgresql://.../postgres
  npx prisma db seed

For a young deployment it is usually simpler to start clean on Supabase.
