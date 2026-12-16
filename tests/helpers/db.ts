import { prisma } from "@/server/lib/prisma";
import { resetRateLimits } from "@/server/lib/rate-limit";

/**
 * Shared integration test helpers. `cleanDatabase` wipes user-owned rows
 * (assets stay seeded).
 */

export async function cleanDatabase(): Promise<void> {
  resetRateLimits();
  await prisma.simulatedTelegramMessage.deleteMany();
  await prisma.notificationAttempt.deleteMany();
  await prisma.alertEvent.deleteMany();
  await prisma.alert.deleteMany();
  await prisma.userWatchlist.deleteMany();
  await prisma.telegramUpdateLog.deleteMany();
  await prisma.telegramLinkToken.deleteMany();
  await prisma.telegramAccount.deleteMany();
  await prisma.passwordResetToken.deleteMany();
  await prisma.session.deleteMany();
  await prisma.user.deleteMany();
  await prisma.latestQuote.deleteMany();
  await prisma.priceSnapshot.deleteMany();
  await prisma.workerHeartbeat.deleteMany();
}

export async function createTestUser(
  email = "user@test.dev",
  name = "Test User",
): Promise<{ userId: string; passwordHash: string }> {
  const { hashPassword } = await import("@/server/lib/crypto");
  const user = await prisma.user.create({
    data: { email, name, passwordHash: await hashPassword("password123") },
  });
  return { userId: user.id, passwordHash: user.passwordHash };
}

/** Simulate a freshly received provider quote for an asset. */
export async function seedQuote(
  symbol: string,
  price: string,
  options: { ageSeconds?: number; provider?: string } = {},
): Promise<void> {
  const asset = await prisma.asset.findUniqueOrThrow({ where: { symbol } });
  const now = new Date();
  const providerTimestamp = new Date(
    now.getTime() - (options.ageSeconds ?? 0) * 1000,
  );
  await prisma.latestQuote.upsert({
    where: { assetId: asset.id },
    create: {
      assetId: asset.id,
      price,
      provider: options.provider ?? "XAUS",
      sourceLabel: "",
      providerTimestamp,
      receivedAt: now,
      isStale: false,
      health: "ok",
    },
    update: {
      price,
      provider: options.provider ?? "XAUS",
      providerTimestamp,
      receivedAt: now,
      isStale: false,
      health: "ok",
      lastError: null,
    },
  });
}
