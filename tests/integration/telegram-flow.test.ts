import { beforeEach, describe, expect, it } from "vitest";
import { cleanDatabase, createTestUser, seedQuote } from "../helpers/db";
import { prisma } from "@/server/lib/prisma";
import { createLinkToken, linkTelegramAccount } from "@/server/modules/telegram/telegram-linking.service";
import { processTelegramUpdate, type TelegramUpdate } from "@/server/modules/telegram/telegram-update.service";
import { setTelegramTransport, type TelegramTransport } from "@/server/modules/telegram/telegram.transport";
import { createAlert } from "@/server/modules/alerts/alerts.service";

let updateCounter = 100;

function textUpdate(chatId: number | string, text: string): TelegramUpdate {
  return {
    update_id: updateCounter++,
    message: {
      message_id: updateCounter,
      chat: { id: chatId },
      from: { id: Number(chatId) || 1, username: "tester" },
      text,
    },
  };
}

function callbackUpdate(chatId: number | string, data: string): TelegramUpdate {
  return {
    update_id: updateCounter++,
    callback_query: {
      id: String(updateCounter),
      from: { id: Number(chatId) || 1, username: "tester" },
      message: { message_id: 1, chat: { id: chatId } },
      data,
    },
  };
}

function captureTransport(): { transport: TelegramTransport; sent: Array<{ chatId: string; text: string; buttons?: unknown }> } {
  const sent: Array<{ chatId: string; text: string; buttons?: unknown }> = [];
  const transport: TelegramTransport = {
    mode: "api",
    async sendMessage(chatId, text, options) {
      sent.push({ chatId, text, buttons: options?.inlineButtons });
      return { ok: true, messageId: sent.length };
    },
    async answerCallbackQuery() {},
  };
  return { transport, sent };
}

describe("telegram account linking", () => {
  beforeEach(async () => {
    await cleanDatabase();
    const { transport } = captureTransport();
    setTelegramTransport(transport);
  });

  it("links via one-time hashed token (scenario: secure linking)", async () => {
    const { userId } = await createTestUser("linker@test.dev");
    const { token } = await createLinkToken(userId);

    // token is stored hashed, not plaintext
    const rows = await prisma.telegramLinkToken.findMany({ where: { userId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).not.toContain(token);
    expect(rows[0]!.usedAt).toBeNull();

    const { processed } = await processTelegramUpdate(textUpdate(555, `/link ${token}`));
    expect(processed).toBe(true);

    const account = await prisma.telegramAccount.findUnique({ where: { telegramChatId: "555" } });
    expect(account?.userId).toBe(userId);

    // token is single-use: consumed
    const consumed = await prisma.telegramLinkToken.findFirstOrThrow({ where: { userId } });
    expect(consumed.usedAt).not.toBeNull();
  });

  it("rejects reused, expired and unknown tokens", async () => {
    const { userId } = await createTestUser("tokens@test.dev");

    const { token } = await createLinkToken(userId);
    await linkTelegramAccount(token, { telegramChatId: "777" });
    await expect(
      linkTelegramAccount(token, { telegramChatId: "778" }), // replay
    ).rejects.toThrow(/already been used/i);

    // expired token — craft the row with the token's real hash
    const { sha256 } = await import("@/server/lib/crypto");
    const expiredTokenValue = "expired-token-value";
    await prisma.telegramLinkToken.create({
      data: {
        userId,
        tokenHash: sha256(expiredTokenValue),
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    await expect(
      linkTelegramAccount(expiredTokenValue, { telegramChatId: "779" }),
    ).rejects.toThrow(/expired/i);

    // a chat cannot be linked to two accounts
    const { userId: other } = await createTestUser("other@test.dev");
    const { token: otherToken } = await createLinkToken(other);
    await linkTelegramAccount(otherToken, { telegramChatId: "555-2" });

    const { userId: third } = await createTestUser("third@test.dev");
    const { token: thirdToken } = await createLinkToken(third);
    await expect(
      linkTelegramAccount(thirdToken, { telegramChatId: "555-2" }),
    ).rejects.toThrow(/already linked/i);
  });

  it("unlinked chats are refused until /link is completed", async () => {
    const { transport, sent } = captureTransport();
    setTelegramTransport(transport);

    await processTelegramUpdate(textUpdate(999, "/alerts"));
    expect(sent[0]!.text).toContain("not linked");

    await processTelegramUpdate(textUpdate(999, "/help")); // always allowed
    expect(sent[1]!.text).toContain("COMMANDS");
  });
});

describe("telegram command flow (same business logic as web)", () => {
  beforeEach(async () => {
    await cleanDatabase();
    setTelegramTransport(null);
  });

  async function linkUser(email: string, chatId: number): Promise<string> {
    const { userId } = await createTestUser(email);
    const { token } = await createLinkToken(userId);
    await processTelegramUpdate(textUpdate(chatId, `/link ${token}`));
    return userId;
  }

  it("creates, lists and controls alerts end-to-end (scenario: telegram = first-class)", async () => {
    const { transport, sent } = captureTransport();
    setTelegramTransport(transport);
    const alice = await linkUser("tg-alice@test.dev", 111);

    // create via telegram with aliases
    const { processed } = await processTelegramUpdate(
      textUpdate(111, "/create gold below 3200 expiry=2h"),
    );
    expect(processed).toBe(true);
    expect(sent.at(-1)!.text).toContain("Alert created");

    const alerts = await prisma.alert.findMany({ where: { userId: alice }, include: { asset: true } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.condition).toBe("BELOW");
    expect(alerts[0]!.createdVia).toBe("telegram");
    expect(alerts[0]!.asset.symbol).toBe("XAUUSD");
    expect(alerts[0]!.expiryAt.getTime()).toBeGreaterThan(Date.now() + 7_000_000);

    // errors produce usage guidance
    await processTelegramUpdate(textUpdate(111, "/create gold sideways 3200 expiry=2h"));
    expect(sent.at(-1)!.text).toContain("Usage");

    await processTelegramUpdate(textUpdate(111, "/create gold below 3200")); // missing expiry
    expect(sent.at(-1)!.text).toContain("Usage");

    // list shows the alert (formatted with thousands separators)
    await processTelegramUpdate(textUpdate(111, "/alerts"));
    expect(sent.at(-1)!.text).toContain("XAUUSD below 3,200");

    // /pause 1 pauses the most recent alert (numeric reference)
    await processTelegramUpdate(textUpdate(111, "/pause 1"));
    const paused = await prisma.alert.findFirstOrThrow({ where: { userId: alice } });
    expect(paused.status).toBe("PAUSED");

    // /resume restores it
    await processTelegramUpdate(textUpdate(111, "/resume 1"));
    const resumed = await prisma.alert.findFirstOrThrow({ where: { userId: alice } });
    expect(resumed.status).toBe("ACTIVE");

    // /price shows provider + freshness
    await seedQuote("XAUUSD", "3637.909912");
    await processTelegramUpdate(textUpdate(111, "/price gold"));
    const priceReply = sent.at(-1)!.text;
    expect(priceReply).toContain("3,637.9099");
    expect(priceReply).toContain("Provider:");
    expect(priceReply).toContain("Freshness: FRESH");
  });

  it("inline button callbacks run the same controls (pause/stop)", async () => {
    const { transport, sent } = captureTransport();
    setTelegramTransport(transport);
    const alice = await linkUser("tg-buttons@test.dev", 222);
    await createAlert(
      alice,
      { assetSymbol: "XAUUSD", condition: "ABOVE", targetPrice: "100", expiryAt: new Date(Date.now() + 3_600_000) },
      { via: "web" },
    );
    const alert = await prisma.alert.findFirstOrThrow({ where: { userId: alice } });
    const shortId = alert.id.slice(-4).toUpperCase();

    const { processed } = await processTelegramUpdate(callbackUpdate(222, `pause:${shortId}`));
    expect(processed).toBe(true);
    const paused = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(paused.status).toBe("PAUSED");
    expect(sent.at(-1)!.text).toContain("Paused");

    await processTelegramUpdate(callbackUpdate(222, `stop:${shortId}`));
    const stopped = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(stopped.status).toBe("STOPPED");
  });

  it("one user's telegram cannot touch another user's alerts (scenario 9)", async () => {
    const { transport, sent } = captureTransport();
    setTelegramTransport(transport);
    const alice = await linkUser("iso-a@test.dev", 333);
    const bob = await linkUser("iso-b@test.dev", 444);

    await createAlert(
      alice,
      { assetSymbol: "XAUUSD", condition: "BELOW", targetPrice: "3200", expiryAt: new Date(Date.now() + 3_600_000) },
      { via: "web" },
    );
    const alert = await prisma.alert.findFirstOrThrow({ where: { userId: alice } });
    const shortId = alert.id.slice(-4).toUpperCase();

    // Bob's chat cannot stop Alice's alert even with the exact id
    await processTelegramUpdate(textUpdate(444, `/stop ${shortId}`));
    expect(sent.at(-1)!.text).toContain("not found");
    const untouched = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(untouched.status).toBe("ACTIVE");

    // Bob cannot list Alice's alerts
    await processTelegramUpdate(textUpdate(444, "/alerts"));
    const bobAlerts = await prisma.alert.findMany({ where: { userId: bob } });
    expect(bobAlerts).toHaveLength(0);
  });

  it("a telegram update is never processed twice (scenario 10)", async () => {
    const { transport, sent } = captureTransport();
    setTelegramTransport(transport);
    await linkUser("dedup@test.dev", 666);

    const update = textUpdate(666, "/help");
    const first = await processTelegramUpdate(update);
    const second = await processTelegramUpdate(update); // Telegram retry
    expect(first.processed).toBe(true);
    expect(second.processed).toBe(false);

    const helpReplies = sent.filter((message) => message.text.includes("COMMANDS"));
    expect(helpReplies).toHaveLength(1);

    const logs = await prisma.telegramUpdateLog.findMany({
      where: { updateId: String(update.update_id) },
    });
    expect(logs).toHaveLength(1);
  });

  it("watchlist commands share web logic (scenario: same services)", async () => {
    const { transport, sent } = captureTransport();
    setTelegramTransport(transport);
    await linkUser("wl@test.dev", 777);

    await processTelegramUpdate(textUpdate(777, "/addasset gold"));
    expect(
      (await prisma.userWatchlist.findMany({ include: { asset: true } })).map((entry) => entry.asset.symbol),
    ).toEqual(["XAUUSD"]);

    await processTelegramUpdate(textUpdate(777, "/watchlist"));
    expect(sent.at(-1)!.text).toContain("YOUR WATCHLIST");

    // duplicate add → conflict message
    await processTelegramUpdate(textUpdate(777, "/addasset gold"));
    expect(sent.at(-1)!.text).toContain("already on your watchlist");

    await processTelegramUpdate(textUpdate(777, "/removeasset gold"));
    expect(
      await prisma.userWatchlist.findMany(),
    ).toHaveLength(0);
  });
});
