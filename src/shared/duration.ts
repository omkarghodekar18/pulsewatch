/**
 * Duration parsing shared between the Telegram command parser ("expiry=2h"),
 * the web form presets and validation. Pure functions, no dependencies.
 */

export type ParsedDuration = {
  milliseconds: number;
};

const DURATION_REGEX =
  /^(\d+(?:\.\d+)?)\s*(ms|s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|week|weeks)$/i;

const UNIT_MS: Record<string, number> = {
  ms: 1,
  s: 1_000,
  sec: 1_000,
  secs: 1_000,
  second: 1_000,
  seconds: 1_000,
  m: 60_000,
  min: 60_000,
  mins: 60_000,
  minute: 60_000,
  minutes: 60_000,
  h: 3_600_000,
  hr: 3_600_000,
  hrs: 3_600_000,
  hour: 3_600_000,
  hours: 3_600_000,
  d: 86_400_000,
  day: 86_400_000,
  days: 86_400_000,
  w: 604_800_000,
  week: 604_800_000,
  weeks: 604_800_000,
};

/** Parse "90", "45s", "30m", "2h", "1d", "2 days". Returns null if invalid. */
export function parseDuration(input: string): ParsedDuration | null {
  const trimmed = input.trim().toLowerCase();
  if (trimmed === "") return null;

  // A bare number is ambiguous — treat as minutes for ergonomics ("expiry=90").
  if (/^\d+$/.test(trimmed)) {
    return { milliseconds: Number(trimmed) * UNIT_MS.m };
  }

  const match = DURATION_REGEX.exec(trimmed);
  if (!match) return null;

  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (!Number.isFinite(value) || value <= 0) return null;

  return { milliseconds: Math.round(value * UNIT_MS[unit]) };
}

/** Split "expiry=2h repeat=1m gold below 3200" into positional args and key=value pairs. */
export function splitCommandArgs(raw: string): {
  positional: string[];
  keyValues: Record<string, string>;
} {
  const positional: string[] = [];
  const keyValues: Record<string, string> = {};

  for (const token of raw.trim().split(/\s+/)) {
    if (token === "") continue;
    const eq = token.indexOf("=");
    if (eq > 0 && /^[a-z][a-z0-9_]*$/i.test(token.slice(0, eq))) {
      const key = token.slice(0, eq).toLowerCase();
      const value = token.slice(eq + 1);
      if (value !== "") keyValues[key] = value;
    } else {
      positional.push(token);
    }
  }

  return { positional, keyValues };
}

/** 119_500 → "2h 59m 30s" (compact human relative for durations). */
export function humanizeDuration(ms: number): string {
  if (ms < 0) return "0s";
  const units: Array<[number, string]> = [
    [86_400_000, "d"],
    [3_600_000, "h"],
    [60_000, "m"],
    [1_000, "s"],
  ];
  let remaining = Math.floor(ms);
  const parts: string[] = [];
  for (const [size, label] of units) {
    if (remaining >= size) {
      const count = Math.floor(remaining / size);
      remaining -= count * size;
      parts.push(`${count}${label}`);
    }
  }
  if (parts.length === 0) return "0s";
  return parts.slice(0, 2).join(" ");
}
