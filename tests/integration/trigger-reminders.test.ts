import { beforeEach, describe, expect, it } from "vitest";
import { cleanDatabase, createTestUser, seedQuote } from "../helpers/db";
import { prisma } from "@/server/lib/prisma";
import { createAlert } from "@/server/modules/alerts/alerts.service";
import { evaluateActiveAlerts, tryTriggerAlert } from "@/server/modules/alerts/alert.engine";
import { processDueNotifications } from "@/server/modules/notifications/notifications.service";
import { setTelegramTransport, type TelegramTransport } from "@/server/modules/telegram/telegram.transport";

const futureDate = (ms: number) => new Date(Date.now() + ms);

interface SentMessage {
  chatId: string;
  text: string;
  buttons?: unknown;
}

function mockTransport(
  behavior: "ok" | "fail" = "ok",
  delayMs = 0,
): { transport: TelegramTransport; sent: SentMessage[] } {
  const sent: SentMessage[] = [];
  const transport: TelegramTransport = {
    mode: "api",
    async sendMessage(chatId, text, options) {
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (behavior === "fail") return { ok: false, error: "502 Bad Gateway" };
      sent.push({ chatId, text, buttons: options?.inlineButtons });
      return { ok: true, messageId: sent.length };
    },
    async answerCallbackQuery() {},
  };
  return { transport, sent };
}

async function createActiveAlert(
  userId: string,
  options: {
    symbol?: string;
    condition?: "ABOVE" | "BELOW";
    target?: string;
    repeat?: number;
  } = {},
) {
  return createAlert(
    userId,
    {
      assetSymbol: options.symbol ?? "XAUUSD",
      condition: options.condition ?? "BELOW",
      targetPrice: options.target ?? "3200",
      expiryAt: futureDate(2 * 3_600_000),
      ...(options.repeat ? { repeatIntervalSeconds: options.repeat } : {}),
    },
    { via: "web" },
  );
}

describe("alert triggering", () => {
  beforeEach(async () => {
    await cleanDatabase();
    setTelegramTransport(null);
  });

  it("triggers an alert exactly once (scenario 1)", async () => {
    const { userId } = await createTestUser();
    await seedQuote("XAUUSD", "3199.50");
    const alert = await createActiveAlert(userId);

    const first = await evaluateActiveAlerts();
    expect(first.triggered).toBe(1);

    const stored = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(stored.status).toBe("TRIGGERED");
    expect(stored.triggerPrice).toBe("3199.50");
    expect(stored.triggeredAt).not.toBeNull();
    expect(stored.nextNotificationAt).not.toBeNull(); // immediate notification scheduled

    const events = await prisma.alertEvent.findMany({
      where: { alertId: alert.id, eventType: "TRIGGERED" },
    });
    expect(events).toHaveLength(1);

    // Second pass: condition still met, but no duplicate trigger.
    const second = await evaluateActiveAlerts();
    expect(second.triggered).toBe(0);
    const stillOne = await prisma.alertEvent.findMany({
      where: { alertId: alert.id, eventType: "TRIGGERED" },
    });
    expect(stillOne).toHaveLength(1);
  });

  it("multiple concurrent workers cannot duplicate a trigger (scenario 7)", async () => {
    const { userId } = await createTestUser();
    await seedQuote("XAUUSD", "3199.99");
    const alert = await createActiveAlert(userId);

    const results = await Promise.all([
      tryTriggerAlert(alert.id, {
        triggerPrice: "3199.99",
        provider: "XAUS",
        sourceLabel: "",
        providerTimestamp: new Date(),
      }),
      tryTriggerAlert(alert.id, {
        triggerPrice: "3199.99",
        provider: "XAUS",
        sourceLabel: "",
        providerTimestamp: new Date(),
      }),
      tryTriggerAlert(alert.id, {
        triggerPrice: "3199.99",
        provider: "XAUS",
        sourceLabel: "",
        providerTimestamp: new Date(),
      }),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1); // exactly one worker won

    const events = await prisma.alertEvent.findMany({
      where: { alertId: alert.id, eventType: "TRIGGERED" },
    });
    expect(events).toHaveLength(1);
  });

  it("does not evaluate alerts for assets without a fresh quote", async () => {
    const { userId } = await createTestUser();
    const alert = await createActiveAlert(userId, { symbol: "BTCUSD", condition: "ABOVE" });

    // No quote at all for BTCUSD
    const stats = await evaluateActiveAlerts();
    expect(stats.triggered).toBe(0);
    const stored = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(stored.status).toBe("ACTIVE");
  });
});

describe("reminder scheduling and delivery", () => {
  beforeEach(async () => {
    await cleanDatabase();
    setTelegramTransport(null);
  });

  async function linkedUserWithTriggeredAlert(chatId = "555") {
    const { userId } = await createTestUser("remindee@test.dev");
    await prisma.telegramAccount.create({
      data: { userId, telegramChatId: chatId, telegramUsername: "tester" },
    });
    await seedQuote("XAUUSD", "3199.50");
    const alert = await createActiveAlert(userId, { repeat: 60 });
    const won = await tryTriggerAlert(alert.id, {
      triggerPrice: "3199.50",
      provider: "XAUS",
      sourceLabel: "",
      providerTimestamp: new Date(),
    });
    expect(won).toBe(true);
    return { userId, alertId: alert.id };
  }

  it("sends the immediate trigger notification, then reminders on the interval (scenarios 2)", async () => {
    const { transport, sent } = mockTransport("ok");
    setTelegramTransport(transport);
    const { alertId } = await linkedUserWithTriggeredAlert();

    const stats = await processDueNotifications();
    expect(stats.sent).toBe(1);
    expect(sent[0]!.text).toContain("PRICE ALERT TRIGGERED");
    expect(sent[0]!.text).toContain("3,199.5");
    expect(sent[0]!.text).toContain("BELOW");
    expect(sent[0]!.buttons).toBeTruthy(); // inline pause/stop buttons

    const alert = await prisma.alert.findUniqueOrThrow({ where: { id: alertId } });
    expect(alert.lastNotificationAt).not.toBeNull();
    expect(alert.nextNotificationAt!.getTime()).toBeGreaterThan(Date.now() + 50_000); // ~60s away

    const attempts = await prisma.notificationAttempt.findMany({ where: { alertId } });
    expect(attempts).toHaveLength(1);
    expect(attempts[0]!.kind).toBe("TRIGGER");
    expect(attempts[0]!.status).toBe("SENT");

    // Simulate the interval passing, then deliver a REMINDER.
    await prisma.alert.update({
      where: { id: alertId },
      data: { nextNotificationAt: new Date(Date.now() - 1_000) },
    });
    const secondPass = await processDueNotifications();
    expect(secondPass.sent).toBe(1);
    expect(sent[1]!.text).toContain("PRICE ALERT REMINDER");
    const reminderAttempts = await prisma.notificationAttempt.findMany({
      where: { alertId },
      orderBy: { createdAt: "asc" },
    });
    expect(reminderAttempts[1]!.kind).toBe("REMINDER");
  });

  it("failed deliveries are retried and never recorded as sent (scenario 11)", async () => {
    const failing = mockTransport("fail");
    setTelegramTransport(failing.transport);
    const { alertId } = await linkedUserWithTriggeredAlert();

    const stats = await processDueNotifications();
    expect(stats.failed).toBe(1);
    expect(stats.sent).toBe(0);

    let alert = await prisma.alert.findUniqueOrThrow({ where: { id: alertId } });
    expect(alert.lastNotificationAt).toBeNull(); // NOT a successful delivery
    expect(alert.deliveryAttempts).toBe(1);
    const backoff = alert.nextNotificationAt!.getTime() - Date.now();
    expect(backoff).toBeGreaterThanOrEqual(10_000); // backoff applied

    const failedAttempt = await prisma.notificationAttempt.findFirstOrThrow({
      where: { alertId },
    });
    expect(failedAttempt.status).toBe("FAILED");
    expect(failedAttempt.error).toContain("502");

    // Recovery: transport works again → SENT recorded, backoff counter reset.
    const working = mockTransport("ok");
    setTelegramTransport(working.transport);
    await prisma.alert.update({
      where: { id: alertId },
      data: { nextNotificationAt: new Date(Date.now() - 1_000) },
    });
    const recovered = await processDueNotifications();
    expect(recovered.sent).toBe(1);

    alert = await prisma.alert.findUniqueOrThrow({ where: { id: alertId } });
    expect(alert.lastNotificationAt).not.toBeNull();
    expect(alert.deliveryAttempts).toBe(0);
  });

  it("two concurrent notification workers cannot double-send (scenario 7)", async () => {
    const { transport, sent } = mockTransport("ok", 150);
    setTelegramTransport(transport);
    const { alertId } = await linkedUserWithTriggeredAlert();

    const [a, b] = await Promise.all([
      processDueNotifications(),
      processDueNotifications(),
    ]);
    expect(a.sent + b.sent).toBe(1);
    expect(sent).toHaveLength(1);

    const attempts = await prisma.notificationAttempt.findMany({
      where: { alertId, status: "SENT" },
    });
    expect(attempts).toHaveLength(1);
  });

  it("skips alerts whose user has no linked telegram, rescheduling them", async () => {
    const { userId } = await createTestUser("nolink@test.dev");
    await seedQuote("XAUUSD", "3199.50");
    const alert = await createActiveAlert(userId);
    await tryTriggerAlert(alert.id, {
      triggerPrice: "3199.50",
      provider: "XAUS",
      sourceLabel: "",
      providerTimestamp: new Date(),
    });

    const { transport } = mockTransport("ok");
    setTelegramTransport(transport);
    const stats = await processDueNotifications();
    expect(stats.sent).toBe(0);
    expect(stats.skipped).toBe(1);

    const stored = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(stored.nextNotificationAt!.getTime()).toBeGreaterThan(Date.now() + 50_000);
  });
});
