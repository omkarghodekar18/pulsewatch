import { describe, expect, it } from "vitest";
import { humanizeDuration, parseDuration, splitCommandArgs } from "@/shared/duration";

describe("parseDuration", () => {
  it("parses standard units", () => {
    expect(parseDuration("45s")?.milliseconds).toBe(45_000);
    expect(parseDuration("30m")?.milliseconds).toBe(1_800_000);
    expect(parseDuration("2h")?.milliseconds).toBe(7_200_000);
    expect(parseDuration("1d")?.milliseconds).toBe(86_400_000);
    expect(parseDuration("3d")?.milliseconds).toBe(3 * 86_400_000);
    expect(parseDuration("90")?.milliseconds).toBe(90 * 60_000); // bare number = minutes
  });

  it("accepts long unit names and mixed case", () => {
    expect(parseDuration("10 minutes")?.milliseconds).toBe(600_000);
    expect(parseDuration("2 Hours")?.milliseconds).toBe(7_200_000);
    expect(parseDuration("1 day")?.milliseconds).toBe(86_400_000);
  });

  it("rejects garbage", () => {
    expect(parseDuration("")).toBeNull();
    expect(parseDuration("abc")).toBeNull();
    expect(parseDuration("1x")).toBeNull();
    expect(parseDuration("h")).toBeNull();
    expect(parseDuration("-5m")).toBeNull();
  });
});

describe("splitCommandArgs", () => {
  it("separates positional args from key=value pairs", () => {
    const result = splitCommandArgs("gold below 3200 expiry=2h repeat=1m");
    expect(result.positional).toEqual(["gold", "below", "3200"]);
    expect(result.keyValues).toEqual({ expiry: "2h", repeat: "1m" });
  });

  it("is case-insensitive on keys and skips empty values", () => {
    const result = splitCommandArgs("BTC above 95000 EXPIRY=1d EMPTY=");
    expect(result.keyValues).toEqual({ expiry: "1d" });
  });

  it("does not split on '=' inside prices", () => {
    const result = splitCommandArgs("xauusd below 3,200");
    expect(result.positional).toEqual(["xauusd", "below", "3,200"]);
  });
});

describe("humanizeDuration", () => {
  it("renders compact human durations", () => {
    expect(humanizeDuration(60_000)).toBe("1m");
    expect(humanizeDuration(7_200_000)).toBe("2h");
    expect(humanizeDuration(119_500)).toBe("1m 59s");
    expect(humanizeDuration(0)).toBe("0s");
    expect(humanizeDuration(-1)).toBe("0s");
    expect(humanizeDuration(86_400_000)).toBe("1d");
  });
});
