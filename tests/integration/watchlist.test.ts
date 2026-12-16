import { beforeEach, describe, expect, it } from "vitest";
import { cleanDatabase, createTestUser } from "../helpers/db";
import {
  addAssetToWatchlist,
  listWatchlist,
  removeAssetFromWatchlist,
} from "@/server/modules/watchlist/watchlist.service";
import { createAlert } from "@/server/modules/alerts/alerts.service";
import { prisma } from "@/server/lib/prisma";

describe("watchlist", () => {
  beforeEach(async () => {
    await cleanDatabase();
  });

  it("adds and removes assets with per-user isolation", async () => {
    const { userId: alice } = await createTestUser("wl-a@test.dev");
    const { userId: bob } = await createTestUser("wl-b@test.dev");

    await addAssetToWatchlist(alice, "XAUUSD");
    await expect(addAssetToWatchlist(alice, "XAUUSD")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(addAssetToWatchlist(alice, "DOGEUSD")).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });

    await addAssetToWatchlist(bob, "BTCUSD");
    expect((await listWatchlist(alice)).map((item) => item.asset.symbol)).toEqual(["XAUUSD"]);
    expect((await listWatchlist(bob)).map((item) => item.asset.symbol)).toEqual(["BTCUSD"]);
  });

  it("removing an asset never deletes its alerts (spec §5)", async () => {
    const { userId } = await createTestUser("wl-keep@test.dev");
    await addAssetToWatchlist(userId, "XAUUSD");

    await createAlert(
      userId,
      { assetSymbol: "XAUUSD", condition: "BELOW", targetPrice: "3200", expiryAt: new Date(Date.now() + 2 * 3_600_000) },
      { via: "web" },
    );

    // without force: warns instead of removing
    const warned = await removeAssetFromWatchlist(userId, "XAUUSD", false);
    expect(warned.removed).toBe(false);
    expect(warned.activeAlerts).toBe(1);
    expect(await prisma.userWatchlist.findMany()).toHaveLength(1); // still there

    // with force: removed, alert survives untouched
    const forced = await removeAssetFromWatchlist(userId, "XAUUSD", true);
    expect(forced.removed).toBe(true);
    expect(await prisma.userWatchlist.findMany()).toHaveLength(0);

    const alert = await prisma.alert.findMany({ where: { userId } });
    expect(alert).toHaveLength(1);
    expect(alert[0]!.status).toBe("ACTIVE");
  });
});
