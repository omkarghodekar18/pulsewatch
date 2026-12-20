/**
 * Seed the supported instruments (idempotent). Run with `npm run db:seed`.
 * All instruments are served exclusively by the MT5 Gateway — `providerSymbol`
 * is the MT5-native instrument name the gateway quotes (usually identical to
 * the platform symbol; edit here when your broker uses suffixes like
 * "XAUUSD.a"). User data is never seeded — accounts are created through
 * registration.
 */

try {
  process.loadEnvFile();
} catch {
  // shell env is fine
}

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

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

async function main() {
  for (const asset of ASSETS) {
    await prisma.asset.upsert({
      where: { symbol: asset.symbol },
      create: asset,
      update: asset,
    });
    console.log(`seeded ${asset.symbol} (${asset.provider})`);
  }
  console.log("done");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
