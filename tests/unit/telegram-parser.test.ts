import { describe, expect, it } from "vitest";
import {
  CommandParseError,
  parseCommand,
  resolveSymbol,
} from "@/server/modules/telegram/telegram-parser";

describe("telegram command parser", () => {
  it("parses /create with aliases, durations and repeat", () => {
    const command = parseCommand("/create gold below 3200 expiry=2h");
    expect(command).toMatchObject({
      command: "create",
      assetSymbol: "XAUUSD",
      condition: "BELOW",
      targetPrice: "3200",
      repeatIntervalSeconds: null,
    });
    expect(command.command === "create" && command.expiryAt.getTime()).toBeGreaterThan(
      Date.now() + 7_100_000,
    );

    const withRepeat = parseCommand("/create BTCUSD above 95000 expiry=1d repeat=5m");
    expect(withRepeat).toMatchObject({
      command: "create",
      assetSymbol: "BTCUSD",
      condition: "ABOVE",
      targetPrice: "95000",
      repeatIntervalSeconds: 300,
    });

    const comma = parseCommand("/create XAUUSD below 3,200.50 expiry=6h");
    expect(comma.command === "create" && comma.targetPrice).toBe("3200.5");
  });

  it("accepts ISO datetimes as expiry", () => {
    const target = new Date(Date.now() + 3 * 3_600_000);
    const iso = target.toISOString();
    const command = parseCommand(`/create ETHUSD above 2800 expiry=${iso}`);
    expect(command.command === "create").toBe(true);
    if (command.command === "create") {
      expect(Math.abs(command.expiryAt.getTime() - target.getTime())).toBeLessThan(1_000);
    }
  });

  it("rejects /create without expiry (mandatory)", () => {
    expect(() => parseCommand("/create gold below 3200")).toThrow(CommandParseError);
    expect(() => parseCommand("/create gold below 3200 expiry=")).toThrow(CommandParseError);
  });

  it("rejects past/too-far expiry and bad intervals", () => {
    expect(() => parseCommand("/create gold below 3200 expiry=1s")).toThrow(
      /at least 1 minute/i,
    );
    expect(() =>
      parseCommand(`/create gold below 3200 expiry=${new Date().toISOString()}`),
    ).toThrow(/future/i);
    expect(() => parseCommand("/create gold below 3200 expiry=1000d")).toThrow(/90 days/i);
    expect(() => parseCommand("/create gold below 3200 expiry=2h repeat=1ms")).toThrow(
      /repeat/i,
    );
  });

  it("rejects invalid assets, conditions and prices", () => {
    // Format-invalid symbol (asset EXISTENCE is validated by the service layer).
    expect(() => parseCommand("/create 12x above 1 expiry=2h")).toThrow(/asset/i);
    expect(() => parseCommand("/create gold sideways 3200 expiry=2h")).toThrow(
      /above.*below/i,
    );
    expect(() => parseCommand("/create gold above -5 expiry=2h")).toThrow(/price/i);
    expect(() => parseCommand("/create gold above 0 expiry=2h")).toThrow(/invalid target price/i);
  });

  it("parses id and asset commands", () => {
    expect(parseCommand("/stop 12")).toMatchObject({ command: "stop", alertId: "12" });
    expect(parseCommand("/pause #A1B2")).toMatchObject({ command: "pause", alertId: "A1B2" });
    expect(parseCommand("/resume 3")).toMatchObject({ command: "resume", alertId: "3" });
    expect(parseCommand("/delete 7")).toMatchObject({ command: "delete", alertId: "7" });
    expect(parseCommand("/status 1")).toMatchObject({ command: "status", alertId: "1" });

    expect(parseCommand("/price gold")).toMatchObject({
      command: "price",
      assetSymbol: "XAUUSD",
    });
    expect(parseCommand("/addasset bitcoin")).toMatchObject({
      command: "addasset",
      assetSymbol: "BTCUSD",
    });
    expect(parseCommand("/removeasset ETH")).toMatchObject({
      command: "removeasset",
      assetSymbol: "ETHUSD",
    });
  });

  it("requires ids and symbols for id/asset commands", () => {
    expect(() => parseCommand("/stop")).toThrow(/usage/i);
    expect(() => parseCommand("/price")).toThrow(/usage/i);
  });

  it("parses simple and link commands", () => {
    expect(parseCommand("/start")).toMatchObject({ command: "start" });
    expect(parseCommand("/help")).toMatchObject({ command: "help" });
    expect(parseCommand("/watchlist")).toMatchObject({ command: "watchlist" });
    expect(parseCommand("/link abc123")).toMatchObject({ command: "link", token: "abc123" });
    expect(() => parseCommand("/link")).toThrow(/usage/i);
  });

  it("supports bot-name suffixes (group chats)", () => {
    expect(parseCommand("/help@MyPriceBot")).toMatchObject({ command: "help" });
  });

  it("parses /alerts with optional status/symbol filters", () => {
    expect(parseCommand("/alerts")).toMatchObject({ command: "alerts" });
    expect(parseCommand("/alerts triggered")).toMatchObject({
      command: "alerts",
      status: "TRIGGERED",
    });
    expect(parseCommand("/alerts gold")).toMatchObject({
      command: "alerts",
      assetSymbol: "XAUUSD",
    });
  });

  it("rejects unknown commands and non-commands", () => {
    expect(() => parseCommand("/frobnicate")).toThrow(/unknown/i);
    expect(() => parseCommand("hello there")).toThrow(/unknown/i);
  });

  it("resolves aliases", () => {
    expect(resolveSymbol("gold")).toBe("XAUUSD");
    expect(resolveSymbol("BITCOIN")).toBe("BTCUSD");
    expect(resolveSymbol("eth")).toBe("ETHUSD");
    expect(resolveSymbol("XAUUSD")).toBe("XAUUSD");
  });
});
