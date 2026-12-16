/**
 * Decimal-exact money math.
 *
 * Prices are represented everywhere as canonical decimal STRINGS
 * (e.g. "3637.909912"). All comparisons and arithmetic are done on scaled
 * BigInt integers — JavaScript floating point is never used for financial
 * decisions. This is the single source of truth for price parsing in the app.
 */

const SCALE = 12n; // decimal places of internal integer representation
const SCALE_FACTOR = 10n ** SCALE;
export type Scaled = bigint;

export class DecimalParseError extends Error {}

/**
 * Parse a decimal string into a scaled BigInt (value * 10^SCALE).
 * Accepts "3200", "3199.50", "0.000001". Rejects negatives, exponents,
 * commas and garbage.
 */
export function parseDecimal(input: string): Scaled {
  const s = String(input).trim();
  if (!/^\d{1,14}(\.\d{1,12})?$/.test(s)) {
    throw new DecimalParseError(`Invalid decimal number: "${input}"`);
  }
  const [intPart, fracPart = ""] = s.split(".");
  const fracPadded = (fracPart + "0".repeat(Number(SCALE))).slice(
    0,
    Number(SCALE),
  );
  return BigInt(intPart) * SCALE_FACTOR + BigInt(fracPadded || "0");
}

/** True when the string is a valid, non-negative decimal usable as a price. */
export function isValidDecimal(input: string): boolean {
  try {
    parseDecimal(input);
    return true;
  } catch {
    return false;
  }
}

/**
 * Canonicalize a price string: validate and trim trailing zeros
 * ("3200.00" → "3200", "3199.50" → "3199.5"). Returns null when invalid.
 */
export function canonicalPrice(input: string): string | null {
  const s = String(input).trim();
  if (!isValidDecimal(s)) return null;
  const [intPart, fracPart = ""] = s.split(".");
  const fracTrimmed = fracPart.replace(/0+$/, "");
  return fracTrimmed ? `${intPart}.${fracTrimmed}` : intPart;
}

export function cmp(a: Scaled, b: Scaled): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Evaluate an alert condition exactly.
 *   ABOVE: current >= target
 *   BELOW: current <= target
 */
export function conditionMet(
  condition: "ABOVE" | "BELOW",
  currentPrice: string,
  targetPrice: string,
): boolean {
  const current = parseDecimal(currentPrice);
  const target = parseDecimal(targetPrice);
  return condition === "ABOVE" ? current >= target : current <= target;
}

/**
 * Percentage change from `from` to `to`, exact to 2dp ("1.23", "-0.45").
 * Returns null when `from` is zero or either input is invalid.
 */
export function percentChange(from: string, to: string): string | null {
  try {
    const a = parseDecimal(from);
    const b = parseDecimal(to);
    if (a === 0n) return null;
    // percentage × 10^4 = (b - a) / a * 100 * 10^4 = (b - a) * 10^6 / a
    const pct4 = ((b - a) * 1_000_000n * SCALE_FACTOR) / a / SCALE_FACTOR;
    const sign = pct4 < 0n ? "-" : "";
    const abs = (pct4 < 0n ? -pct4 : pct4).toString().padStart(5, "0");
    const whole = abs.slice(0, -4) || "0";
    const frac = abs.slice(-4, -2);
    return `${sign}${whole}.${frac}`;
  } catch {
    return null;
  }
}

/**
 * Format a canonical decimal string for display: thousands separators,
 * trimmed trailing zeros (display only — never used for comparisons).
 */
export function formatPrice(input: string, maxFractionDigits = 4): string {
  const s = String(input).trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!match) return s;
  const [, intPart, fracRaw = ""] = match;
  let frac = fracRaw.replace(/0+$/, "");
  if (frac.length > maxFractionDigits) {
    frac = frac.slice(0, maxFractionDigits);
  }
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac ? `${grouped}.${frac}` : grouped;
}

/** Safe display number for charts (floats only for pixels, never decisions). */
export function toDisplayNumber(input: string): number {
  const n = Number(input);
  return Number.isFinite(n) ? n : 0;
}
