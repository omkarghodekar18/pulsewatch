import { env } from "@/server/config/env";
import { prisma } from "@/server/lib/prisma";
import { logger } from "@/server/lib/logger";
import { badRequest, conflict } from "@/server/lib/errors";
import { generateToken, sha256 } from "@/server/lib/crypto";

/**
 * Secure Telegram account linking:
 *   1. dashboard generates a one-time token (returned ONCE, stored hashed)
 *   2. user sends /link TOKEN to the bot
 *   3. bot backend validates (hash, expiry, unused) and consumes it
 *   4. chat id is associated with the user
 */

const log = logger.child({ module: "telegram-linking" });

export async function createLinkToken(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = generateToken(24);
  const expiresAt = new Date(Date.now() + env.LINK_TOKEN_TTL_MINUTES * 60_000);

  // One live token per user: invalidate previous, unconsumed tokens.
  await prisma.telegramLinkToken.updateMany({
    where: { userId, usedAt: null, expiresAt: { gt: new Date() } },
    data: { expiresAt: new Date() }, // effectively invalidated
  });

  await prisma.telegramLinkToken.create({
    data: { userId, tokenHash: sha256(token), expiresAt },
  });

  log.info("link token created", { userId });
  return { token, expiresAt };
}

export interface LinkResult {
  telegramChatId: string;
  telegramUserId: string | null;
  telegramUsername: string | null;
  userDisplayName: string;
}

/**
 * Consume a linking token sent via /link. Single-use, expiring, hashed.
 * Throws on any anomaly; a Telegram chat can only be linked to one account.
 */
export async function linkTelegramAccount(
  rawToken: string,
  identity: { telegramChatId: string; telegramUserId?: string | null; telegramUsername?: string | null },
): Promise<LinkResult> {
  const tokenHash = sha256(rawToken.trim());
  const record = await prisma.telegramLinkToken.findUnique({ where: { tokenHash } });

  if (!record) {
    throw badRequest("Unknown linking token. Generate a new one in Settings → Telegram.");
  }
  if (record.usedAt) {
    throw badRequest("This linking token has already been used. Generate a new one.");
  }
  if (record.expiresAt.getTime() < Date.now()) {
    throw badRequest("This linking token has expired. Generate a new one.");
  }

  const existingAccount = await prisma.telegramAccount.findUnique({
    where: { telegramChatId: identity.telegramChatId },
  });
  if (existingAccount && existingAccount.userId !== record.userId) {
    throw conflict("This Telegram chat is already linked to a different account.");
  }

  const [account] = await prisma.$transaction([
    prisma.telegramAccount.upsert({
      where: { telegramChatId: identity.telegramChatId },
      create: {
        userId: record.userId,
        telegramChatId: identity.telegramChatId,
        telegramUserId: identity.telegramUserId ?? null,
        telegramUsername: identity.telegramUsername ?? null,
        isActive: true,
      },
      update: {
        userId: record.userId,
        telegramUserId: identity.telegramUserId ?? null,
        telegramUsername: identity.telegramUsername ?? null,
        isActive: true,
      },
    }),
    prisma.telegramLinkToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
  ]);

  const user = await prisma.user.findUnique({ where: { id: record.userId } });
  log.info("telegram account linked", { userId: record.userId, chatLinked: true });

  return {
    telegramChatId: account.telegramChatId,
    telegramUserId: account.telegramUserId,
    telegramUsername: account.telegramUsername,
    userDisplayName: user?.name ?? "",
  };
}

export async function unlinkTelegramAccount(userId: string): Promise<void> {
  await prisma.telegramAccount.deleteMany({ where: { userId } });
  log.info("telegram account unlinked", { userId });
}

export async function getTelegramStatus(userId: string): Promise<{
  linked: boolean;
  telegramUsername: string | null;
  telegramChatId: string | null;
  linkedAt: Date | null;
}> {
  const account = await prisma.telegramAccount.findUnique({ where: { userId } });
  return {
    linked: account !== null && account.isActive,
    telegramUsername: account?.telegramUsername ?? null,
    telegramChatId: account?.telegramChatId ?? null,
    linkedAt: account?.linkedAt ?? null,
  };
}
