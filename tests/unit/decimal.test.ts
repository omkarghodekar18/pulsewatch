import { describe, expect, it } from "vitest";
import {
  canonicalPrice,
  conditionMet,
  formatPrice,
  isValidDecimal,
  parseDecimal,
  percentChange,
} from "@/server/lib/decimal";

describe("decimal parsing", () => {
  it("parses exact decimal strings to scaled BigInt", () => {
    expect(parseDecimal("3200")).toBe(3200n * 10n ** 12n);
    expect(parseDecimal("3199.50")).toBe(3199500000000000n);
    expect(parseDecimal("0.000001")).toBe(1000000n);
  });

  it("rejects invalid numbers", () => {
    expect(() => parseDecimal("-1")).toThrow();
    expect(() => parseDecimal("1,5")).toThrow();
    expect(() => parseDecimal("1e5")).toThrow();
    expect(() => parseDecimal("abc")).toThrow();
    expect(() => parseDecimal("")).toThrow();
    expect(() => parseDecimal("1.2.3")).toThrow();
    expect(() => parseDecimal(" 5 ")).not.toThrow(); // trimmed
    expect(() => parseDecimal("1.123456789012")).not.toThrow(); // 12dp max
    expect(() => parseDecimal("1.1234567890123")).toThrow(); // 13dp
  });

  it("canonicalizes prices", () => {
    expect(canonicalPrice("3200.00")).toBe("3200");
    expect(canonicalPrice(" 3199.50 ")).toBe("3199.5");
    expect(canonicalPrice("0.5000")).toBe("0.5");
    expect(canonicalPrice("12")).toBe("12");
    expect(canonicalPrice("-3")).toBeNull();
    expect(canonicalPrice("nonsense")).toBeNull();
  });

  it("validates decimals", () => {
    expect(isValidDecimal("10.5")).toBe(true);
    expect(isValidDecimal("10.5.5")).toBe(false);
  });
});

describe("condition evaluation (exact, no floats)", () => {
  it("ABOVE triggers at target and above", () => {
    expect(conditionMet("ABOVE", "95000", "95000")).toBe(true);
    expect(conditionMet("ABOVE", "95000.01", "95000")).toBe(true);
    expect(conditionMet("ABOVE", "94999.99", "95000")).toBe(false);
  });

  it("BELOW triggers at target and below", () => {
    expect(conditionMet("BELOW", "3200", "3200")).toBe(true);
    expect(conditionMet("BELOW", "3199.99", "3200")).toBe(true);
    expect(conditionMet("BELOW", "3200.01", "3200")).toBe(false);
  });

  it("compares values that are lossy as floats (12-digit precision)", () => {
    // In float math 0.3 === 0.299999999999 rounds equal; the scaled-BigInt
    // comparison stays exact.
    expect(conditionMet("ABOVE", "0.3", "0.299999999999")).toBe(true);
    expect(conditionMet("ABOVE", "0.299999999999", "0.3")).toBe(false);
    expect(conditionMet("BELOW", "0.200000000001", "0.2")).toBe(false);
    expect(conditionMet("BELOW", "0.199999999999", "0.2")).toBe(true);
  });

  it("handles large and small magnitudes (within the 14-digit integer cap)", () => {
    expect(conditionMet("ABOVE", "99999999999999.5", "99999999999999")).toBe(true);
    expect(conditionMet("ABOVE", "99999999999999", "99999999999999")).toBe(true);
    expect(conditionMet("ABOVE", "99999999999998", "99999999999999")).toBe(false);
    expect(conditionMet("BELOW", "0.000000000001", "0.000000000002")).toBe(true);
  });
});

describe("percent change", () => {
  it("computes exact percentage changes", () => {
    expect(percentChange("100", "101")).toBe("1.00");
    expect(percentChange("100", "99")).toBe("-1.00");
    expect(percentChange("3637.909912", "3700.5")).toBe("1.72");
    expect(percentChange("100", "100")).toBe("0.00");
  });

  it("returns null for zero base or invalid input", () => {
    expect(percentChange("0", "10")).toBeNull();
    expect(percentChange("abc", "10")).toBeNull();
    expect(percentChange("10", "abc")).toBeNull();
  });
});

describe("formatting", () => {
  it("groups thousands and trims zeros", () => {
    expect(formatPrice("3637.909912")).toBe("3,637.9099");
    expect(formatPrice("97000")).toBe("97,000");
    expect(formatPrice("0.5")).toBe("0.5");
    expect(formatPrice("3200.00")).toBe("3,200");
  });

  it("caps fraction digits", () => {
    expect(formatPrice("3637.909912", 2)).toBe("3,637.90");
  });
});
