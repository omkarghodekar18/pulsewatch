import { beforeEach, describe, expect, it } from "vitest";
import { cleanDatabase, createTestUser, seedQuote } from "../helpers/db";
import { prisma } from "@/server/lib/prisma";
import {
  createAlert,
  pauseAlert,
  resumeAlert,
  stopAlert,
  deleteAlert,
} from "@/server/modules/alerts/alerts.service";
import { evaluateActiveAlerts, expireDueAlerts, tryTriggerAlert } from "@/server/modules/alerts/alert.engine";
import { processDueNotifications } from "@/server/modules/notifications/notifications.service";
import { setTelegramTransport, type TelegramTransport } from "@/server/modules/telegram/telegram.transport";

const futureDate = (ms: number) => new Date(Date.now() + ms);

function mockTransport() {
  const sent: Array<{ chatId: string; text: string }> = [];
  const transport: TelegramTransport = {
    mode: "api",
    async sendMessage(chatId, text) {
      sent.push({ chatId, text });
      return { ok: true, messageId: 1 };
    },
    async answerCallbackQuery() {},
  };
  return { transport, sent };
}

async function activeAlert(userId: string, repeat = 60) {
  return createAlert(
    userId,
    {
      assetSymbol: "XAUUSD",
      condition: "BELOW",
      targetPrice: "3200",
      expiryAt: futureDate(2 * 3_600_000),
      repeatIntervalSeconds: repeat,
    },
    { via: "web" },
  );
}

async function triggeredAlert(userId: string, chatId = "555") {
  await prisma.telegramAccount.create({
    data: { userId, telegramChatId: chatId },
  });
  await seedQuote("XAUUSD", "3199.50");
  const alert = await activeAlert(userId);
  const won = await tryTriggerAlert(alert.id, {
    triggerPrice: "3199.50",
    provider: "XAUS",
    sourceLabel: "",
    providerTimestamp: new Date(),
  });
  expect(won).toBe(true);
  return alert;
}

describe("pause / resume / stop", () => {
  beforeEach(async () => {
    await cleanDatabase();
    setTelegramTransport(null);
  });

  it("pausing stops monitoring and reminders (scenario 3)", async () => {
    const { userId } = await createTestUser();
    await seedQuote("XAUUSD", "3300"); // price NOT meeting condition yet
    const alert = await activeAlert(userId);

    await pauseAlert(userId, alert.id);
    const stored = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(stored.status).toBe("PAUSED");
    expect(stored.pausedFromStatus).toBe("ACTIVE");
    expect(stored.nextNotificationAt).toBeNull();

    // Price crosses the target while paused — must NOT trigger.
    await seedQuote("XAUUSD", "3199");
    await evaluateActiveAlerts();
    const afterMonitor = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(afterMonitor.status).toBe("PAUSED"); // untouched
  });

  it("pausing a triggered alert stops reminders; resume restores them (scenario 3+4)", async () => {
    const { userId } = await createTestUser("pr@test.dev");
    const alert = await triggeredAlert(userId);
    const { transport, sent } = mockTransport();
    setTelegramTransport(transport);

    // deliver the trigger notification first
    await processDueNotifications();
    expect(sent).toHaveLength(1);

    await pauseAlert(userId, alert.id);
    await prisma.alert.update({
      where: { id: alert.id },
      data: { nextNotificationAt: new Date(Date.now() - 1000) },
    });
    // PAUSED + nextNotificationAt forced due — worker must ignore paused alerts
    const whilePaused = await processDueNotifications();
    expect(whilePaused.sent).toBe(0);

    // resume restores the TRIGGERED state and immediately schedules a reminder
    const resumed = await resumeAlert(userId, alert.id);
    expect(resumed.status).toBe("TRIGGERED");
    expect(resumed.nextNotificationAt).not.toBeNull();
    const afterResume = await processDueNotifications();
    expect(afterResume.sent).toBe(1);
  });

  it("resuming an ACTIVE-paused alert restores monitoring without duplicate triggers (scenario 4)", async () => {
    const { userId } = await createTestUser("resume-active@test.dev");
    await seedQuote("XAUUSD", "3300");
    const alert = await activeAlert(userId);

    await pauseAlert(userId, alert.id);
    const resumed = await resumeAlert(userId, alert.id);
    expect(resumed.status).toBe("ACTIVE");
    expect(resumed.nextNotificationAt).toBeNull();

    // price now below target — the monitor triggers exactly once on the next pass
    await seedQuote("XAUUSD", "3199");
    const stats = await evaluateActiveAlerts();
    expect(stats.triggered).toBe(1);
    const events = await prisma.alertEvent.findMany({
      where: { alertId: alert.id, eventType: "TRIGGERED" },
    });
    expect(events).toHaveLength(1);
  });

  it("stopping permanently ends reminders; stop is terminal (scenario 5)", async () => {
    const { userId } = await createTestUser("stopper@test.dev");
    const alert = await triggeredAlert(userId);
    const { transport } = mockTransport();
    setTelegramTransport(transport);

    await stopAlert(userId, alert.id);
    const stored = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(stored.status).toBe("STOPPED");
    expect(stored.nextNotificationAt).toBeNull();

    // force a due reminder — must not send
    await prisma.alert.update({
      where: { id: alert.id },
      data: { nextNotificationAt: new Date(Date.now() - 1000) },
    });
    const stats = await processDueNotifications();
    expect(stats.sent).toBe(0);

    // invalid transitions rejected
    await expect(stopAlert(userId, alert.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(pauseAlert(userId, alert.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(resumeAlert(userId, alert.id)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("validates the full state machine", async () => {
    const { userId } = await createTestUser("machine@test.dev");
    await seedQuote("XAUUSD", "3300");
    const alert = await activeAlert(userId);

    // ACTIVE: can pause, stop
    await pauseAlert(userId, alert.id);
    // PAUSED: cannot pause again
    await expect(pauseAlert(userId, alert.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await resumeAlert(userId, alert.id);
    // ACTIVE again
    await stopAlert(userId, alert.id);
    // STOPPED: nothing works
    await expect(resumeAlert(userId, alert.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(stopAlert(userId, alert.id)).rejects.toMatchObject({ code: "CONFLICT" });

    // delete works from any status
    const fresh = await activeAlert(userId);
    await deleteAlert(userId, fresh.id);
    await expect(prisma.alert.findUnique({ where: { id: fresh.id } })).resolves.toBeNull();
  });
});

describe("mandatory expiry", () => {
  beforeEach(async () => {
    await cleanDatabase();
    setTelegramTransport(null);
  });

  it("expiry stops monitoring and notifications (scenario 6)", async () => {
    const { userId } = await createTestUser("expirer@test.dev");
    const alert = await triggeredAlert(userId);
    const { transport, sent } = mockTransport();
    setTelegramTransport(transport);

    // Force the expiry to be reached.
    await prisma.alert.update({
      where: { id: alert.id },
      data: { expiryAt: new Date(Date.now() - 1_000) },
    });

    const stats = await expireDueAlerts();
    expect(stats.expired).toBe(1);

    const stored = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(stored.status).toBe("EXPIRED");
    expect(stored.nextNotificationAt).toBeNull(); // reminders stopped

    const events = await prisma.alertEvent.findMany({
      where: { alertId: alert.id, eventType: "EXPIRED" },
    });
    expect(events).toHaveLength(1);

    // idempotent: second sweep does nothing
    const again = await expireDueAlerts();
    expect(again.expired).toBe(0);

    // notifications for expired alerts are never sent
    await prisma.alert.update({
      where: { id: alert.id },
      data: { nextNotificationAt: new Date(Date.now() - 1000) },
    });
    const afterExpiry = await processDueNotifications();
    expect(afterExpiry.sent).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it("expires ACTIVE alerts too (no trigger after expiry)", async () => {
    const { userId } = await createTestUser("expire-active@test.dev");
    await seedQuote("XAUUSD", "3199"); // condition met — but expiry first
    const alert = await activeAlert(userId);
    await prisma.alert.update({
      where: { id: alert.id },
      data: { expiryAt: new Date(Date.now() - 1_000) },
    });

    // Monitor runs BEFORE the expiry worker: it must not trigger expired alerts
    const stats = await evaluateActiveAlerts();
    expect(stats.triggered).toBe(0);

    const expiry = await expireDueAlerts();
    expect(expiry.expired).toBe(1);
  });

  it("expired alerts cannot be resumed", async () => {
    const { userId } = await createTestUser("expired-resume@test.dev");
    await seedQuote("XAUUSD", "3300");
    const alert = await activeAlert(userId);
    await pauseAlert(userId, alert.id);
    await prisma.alert.update({
      where: { id: alert.id },
      data: { expiryAt: new Date(Date.now() - 1_000) },
    });
    await expireDueAlerts();
    await expect(resumeAlert(userId, alert.id)).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
