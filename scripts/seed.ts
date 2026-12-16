/**
 * Seed the supported assets (idempotent). Run with `npm run db:seed`.
 * User data is never seeded — accounts are created through registration.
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
    provider: "XAUS",
    providerSymbol: "xau",
    sortOrder: 1,
  },
  {
    symbol: "BTCUSD",
    name: "Bitcoin",
    baseCurrency: "BTC",
    quoteCurrency: "USD",
    provider: "COINBASE",
    providerSymbol: "BTC-USD",
    sortOrder: 2,
  },
  {
    symbol: "ETHUSD",
    name: "Ethereum",
    baseCurrency: "ETH",
    quoteCurrency: "USD",
    provider: "COINBASE",
    providerSymbol: "ETH-USD",
    sortOrder: 3,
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
