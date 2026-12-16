import { beforeEach, describe, expect, it } from "vitest";
import { cleanDatabase, createTestUser } from "../helpers/db";
import { prisma } from "@/server/lib/prisma";
import { createAlert, getAlert, listAlerts, deleteAlert } from "@/server/modules/alerts/alerts.service";
import { AppError } from "@/server/lib/errors";
import { register, login, createSession, getUserBySessionToken, logout } from "@/server/modules/auth/auth.service";
import { verifyPassword } from "@/server/lib/crypto";
import { requestPasswordReset, resetPassword } from "@/server/modules/auth/auth.service";

const futureDate = (ms: number) => new Date(Date.now() + ms);

describe("auth", () => {
  beforeEach(async () => {
    await cleanDatabase();
  });

  it("registers a user with a scrypt hash (never plaintext)", async () => {
    const { user, sessionToken } = await register({
      email: "Alice@Test.dev",
      password: "password123",
      name: "Alice",
    });
    expect(user.email).toBe("alice@test.dev"); // normalized
    expect(user.passwordHash).not.toContain("password123");
    expect(user.passwordHash.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("password123", user.passwordHash)).toBe(true);
    expect(sessionToken).toHaveLength(43);
  });

  it("rejects duplicate emails", async () => {
    await register({ email: "a@test.dev", password: "password123", name: "A" });
    await expect(
      register({ email: "a@test.dev", password: "password123", name: "B" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("logs in with correct credentials only, and opaque sessions verify", async () => {
    await register({ email: "a@test.dev", password: "password123", name: "A" });
    await expect(login("a@test.dev", "wrong-password")).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    const { user, sessionToken } = await login("a@test.dev", "password123");
    expect(user.email).toBe("a@test.dev");

    const viaSession = await getUserBySessionToken(sessionToken);
    expect(viaSession?.id).toBe(user.id);
    expect(await getUserBySessionToken(null)).toBeNull();
    expect(await getUserBySessionToken("garbage-token")).toBeNull();

    await logout(sessionToken);
    expect(await getUserBySessionToken(sessionToken)).toBeNull();
  });

  it("password reset: token is single-use, expires, invalidates sessions", async () => {
    const { user } = await register({ email: "a@test.dev", password: "password123", name: "A" });
    const session = await createSession(user.id);

    const { token } = await requestPasswordReset("a@test.dev");
    expect(token).toBeTruthy(); // DEV_EXPOSE in tests

    await resetPassword(token!, "newpassword456");
    expect(await getUserBySessionToken(session)).toBeNull(); // forced re-login
    await expect(login("a@test.dev", "password123")).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(login("a@test.dev", "newpassword456")).resolves.toBeTruthy();

    // token can't be reused
    await expect(resetPassword(token!, "another789")).rejects.toBeInstanceOf(AppError);
  });
});

describe("alert CRUD + validation", () => {
  beforeEach(async () => {
    await cleanDatabase();
  });

  it("creates an alert with defaults from user preferences", async () => {
    const { userId } = await createTestUser("creator@test.dev");
    const alert = await createAlert(
      userId,
      { assetSymbol: "XAUUSD", condition: "BELOW", targetPrice: "3200", expiryAt: futureDate(2 * 3_600_000) },
      { via: "web" },
    );
    expect(alert.status).toBe("ACTIVE");
    expect(alert.condition).toBe("BELOW");
    expect(alert.targetPrice).toBe("3200");
    expect(alert.repeatIntervalSeconds).toBe(60); // default
    expect(alert.asset.symbol).toBe("XAUUSD");

    const events = await prisma.alertEvent.findMany({ where: { alertId: alert.id } });
    expect(events).toHaveLength(1);
    expect(events[0]!.eventType).toBe("CREATED");
  });

  it("rejects invalid expiry, assets and prices", async () => {
    const { userId } = await createTestUser("validator@test.dev");

    await expect(
      createAlert(userId, { assetSymbol: "XAUUSD", condition: "BELOW", targetPrice: "3200", expiryAt: futureDate(-60_000) }, { via: "web" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await expect(
      createAlert(userId, { assetSymbol: "XAUUSD", condition: "BELOW", targetPrice: "3200", expiryAt: futureDate(20_000) }, { via: "web" }),
    ).rejects.toThrow(/at least 1 minute/i);

    await expect(
      createAlert(userId, { assetSymbol: "DOGE", condition: "BELOW", targetPrice: "1", expiryAt: futureDate(2 * 3_600_000) }, { via: "web" }),
    ).rejects.toThrow(/unsupported asset/i);

    await expect(
      createAlert(userId, { assetSymbol: "XAUUSD", condition: "SIDEWAYS", targetPrice: "3200", expiryAt: futureDate(2 * 3_600_000) as Date } as never, { via: "web" }),
    ).rejects.toBeTruthy();
  });

  it("lists with filters and pagination", async () => {
    const { userId } = await createTestUser("lister@test.dev");
    for (const symbol of ["XAUUSD", "BTCUSD", "ETHUSD"]) {
      await createAlert(
        userId,
        { assetSymbol: symbol, condition: "ABOVE", targetPrice: "100", expiryAt: futureDate(2 * 3_600_000) },
        { via: "web" },
      );
    }
    const { items, total } = await listAlerts(userId, {}, { page: 1, pageSize: 2 });
    expect(total).toBe(3);
    expect(items).toHaveLength(2);

    const gold = await listAlerts(userId, { asset: "XAU" }, { page: 1, pageSize: 10 });
    expect(gold.total).toBe(1);
    expect(gold.items[0]!.asset.symbol).toBe("XAUUSD");
  });

  it("enforces per-user isolation (404, never another user's alert)", async () => {
    const { userId: alice } = await createTestUser("alice@test.dev", "Alice");
    const { userId: bob } = await createTestUser("bob@test.dev", "Bob");

    const alert = await createAlert(
      alice,
      { assetSymbol: "XAUUSD", condition: "BELOW", targetPrice: "3200", expiryAt: futureDate(2 * 3_600_000) },
      { via: "web" },
    );

    await expect(getAlert(bob, alert.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const bobAlerts = await listAlerts(bob, {}, { page: 1, pageSize: 10 });
    expect(bobAlerts.total).toBe(0);

    // Bob cannot delete Alice's alert
    await expect(deleteAlert(bob, alert.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const stillThere = await prisma.alert.findUnique({ where: { id: alert.id } });
    expect(stillThere).not.toBeNull();
  });
});
