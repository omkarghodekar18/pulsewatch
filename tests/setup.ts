/**
 * Vitest setup — runs before each test FILE (singleFork: one process for the
 * whole run). Points Prisma at a test database, applies the real migrations
 * once, and re-seeds assets idempotently for every file. User rows are wiped
 * by tests/helpers/db.cleanDatabase() between tests.
 *
 * NOTE: the DB file is only created once per RUN — deleting it between files
 * would invalidate the cached PrismaClient connection in the shared process.
 */

import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dbFile = join(tmpdir(), "pulsewatch-test.db");
Object.assign(process.env, {
  NODE_ENV: "test",
  DATABASE_URL: `file:${dbFile}`,
  TELEGRAM_WEBHOOK_SECRET: "test-webhook-secret",
  TELEGRAM_MODE: "simulator",
  DEV_EXPOSE_PASSWORD_RESET_TOKEN: "true",
});
const globalForSetup = globalThis as unknown as { __pulsewatchTestBootstrapped?: boolean };

if (!globalForSetup.__pulsewatchTestBootstrapped) {
  rmSync(dbFile, { force: true });
  rmSync(`${dbFile}-journal`, { force: true });
  rmSync(`${dbFile}-wal`, { force: true });
  rmSync(`${dbFile}-shm`, { force: true });

  execSync("npx prisma migrate deploy", {
    cwd: process.cwd(),
    stdio: "pipe",
    env: { ...process.env },
  });

  process.on("exit", () => {
    rmSync(dbFile, { force: true });
    rmSync(`${dbFile}-journal`, { force: true });
    rmSync(`${dbFile}-wal`, { force: true });
    rmSync(`${dbFile}-shm`, { force: true });
  });

  globalForSetup.__pulsewatchTestBootstrapped = true;
}

// Import AFTER the environment is configured.
const { prisma } = await import("@/server/lib/prisma");

// Mirrors scripts/seed.ts: every instrument is served by the MT5 Gateway.
const ASSETS = [
  {
    symbol: "XAUUSD",
    name: "Gold (Spot)",
    baseCurrency: "XAU",
    quoteCurrency: "USD",
    provider: "MT5",
    providerSymbol: "XAUUSD",
    sortOrder: 1,
  },
  {
    symbol: "EURUSD",
    name: "Euro / US Dollar",
    baseCurrency: "EUR",
    quoteCurrency: "USD",
    provider: "MT5",
    providerSymbol: "EURUSD",
    sortOrder: 2,
  },
  {
    symbol: "GBPUSD",
    name: "British Pound / US Dollar",
    baseCurrency: "GBP",
    quoteCurrency: "USD",
    provider: "MT5",
    providerSymbol: "GBPUSD",
    sortOrder: 3,
  },
  {
    symbol: "USDJPY",
    name: "US Dollar / Japanese Yen",
    baseCurrency: "USD",
    quoteCurrency: "JPY",
    provider: "MT5",
    providerSymbol: "USDJPY",
    sortOrder: 4,
  },
  {
    symbol: "AUDUSD",
    name: "Australian Dollar / US Dollar",
    baseCurrency: "AUD",
    quoteCurrency: "USD",
    provider: "MT5",
    providerSymbol: "AUDUSD",
    sortOrder: 5,
  },
  {
    symbol: "BTCUSD",
    name: "Bitcoin",
    baseCurrency: "BTC",
    quoteCurrency: "USD",
    provider: "MT5",
    providerSymbol: "BTCUSD",
    sortOrder: 6,
  },
  {
    symbol: "ETHUSD",
    name: "Ethereum",
    baseCurrency: "ETH",
    quoteCurrency: "USD",
    provider: "MT5",
    providerSymbol: "ETHUSD",
    sortOrder: 7,
  },
];

for (const asset of ASSETS) {
  await prisma.asset.upsert({ where: { symbol: asset.symbol }, create: asset, update: {} });
}

export {};
