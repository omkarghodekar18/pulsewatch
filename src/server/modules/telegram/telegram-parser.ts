import { splitCommandArgs, parseDuration } from "@/shared/duration";
import { ASSET_ALIASES } from "@/shared/constants";
import { canonicalPrice } from "@/server/lib/decimal";

/**
 * Telegram command parser — strict, testable, alias-aware.
 *
 * Supported:
 *   /link TOKEN
 *   /create <symbol|alias> <above|below> <price> expiry=<30m|2h|1d|ISO> [repeat=<dur>]
 *   /alerts [active|triggered|paused|stopped|expired|all] [symbol]
 *   /stop|/pause|/resume|/delete|/status <id>
 *   /watchlist · /addasset <sym> · /removeasset <sym> · /price <sym>
 *   /start · /help
 */

export type CommandName =
  | "start"
  | "help"
  | "link"
  | "create"
  | "alerts"
  | "stop"
  | "pause"
  | "resume"
  | "delete"
  | "status"
  | "watchlist"
  | "addasset"
  | "removeasset"
  | "price"
  | "unknown";

export interface BaseCommand {
  command: CommandName;
}

export interface LinkCommand extends BaseCommand {
  command: "link";
  token: string;
}

export interface CreateCommand extends BaseCommand {
  command: "create";
  assetSymbol: string;
  condition: "ABOVE" | "BELOW";
  targetPrice: string;
  expiryAt: Date;
  repeatIntervalSeconds: number | null;
}

export interface AlertsCommand extends BaseCommand {
  command: "alerts";
  status?: string;
  assetSymbol?: string;
}

export interface IdCommand extends BaseCommand {
  command: "stop" | "pause" | "resume" | "delete" | "status";
  alertId: string;
}

export interface WatchlistCommand extends BaseCommand {
  command: "addasset" | "removeasset";
  assetSymbol: string;
}

export interface PriceCommand extends BaseCommand {
  command: "price";
  assetSymbol: string;
}

export interface SimpleCommand extends BaseCommand {
  command: "start" | "help" | "watchlist";
}

export type ParsedCommand =
  | LinkCommand
  | CreateCommand
  | AlertsCommand
  | IdCommand
  | WatchlistCommand
  | PriceCommand
  | SimpleCommand;

export class CommandParseError extends Error {
  readonly usageHint: string;
  constructor(message: string, usageHint?: string) {
    super(message);
    this.usageHint = usageHint ?? "";
  }
}

function resolveSymbol(input: string): string {
  const lowered = input.toLowerCase().replace(/[@:]/g, "");
  return ASSET_ALIASES[lowered] ?? input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Parse an expiry value: duration ("2h"), bare minutes ("120") or ISO datetime. */
function parseExpiryValue(value: string): Date {
  const duration = parseDuration(value);
  if (duration) {
    const target = new Date(Date.now() + duration.milliseconds);
    if (target.getTime() <= Date.now() + 30_000) {
      throw new CommandParseError("Expiry must be at least 1 minute in the future.");
    }
    if (target.getTime() > Date.now() + 90 * 86_400_000) {
      throw new CommandParseError("Expiry cannot be more than 90 days ahead.");
    }
    return target;
  }

  // ISO or ISO-like datetime: 2030-01-31, 2030-01-31T14:30, 2030-01-31 14:30
  const normalized = value.includes("T") ? value : value.replace(" ", "T");
  const candidates = [
    normalized,
    `${normalized}:00Z`,
    `${normalized}:00`,
    `${normalized}:00.000Z`,
  ];
  for (const candidate of candidates) {
    const date = new Date(candidate);
    if (!Number.isNaN(date.getTime())) {
      if (date.getTime() <= Date.now() + 30_000) {
        throw new CommandParseError("Expiry must be in the future.");
      }
      return date;
    }
  }
  throw new CommandParseError(
    `Invalid expiry "${value}". Use a duration like 2h/1d or a datetime like 2030-01-31T14:30.`,
  );
}

function parseRepeatValue(value: string): number {
  const duration = parseDuration(value);
  if (!duration || duration.milliseconds < 10_000) {
    throw new CommandParseError('Invalid repeat interval. Use e.g. repeat=1m (minimum 10s).');
  }
  return Math.round(duration.milliseconds / 1000);
}

export function parseCommand(rawText: string): ParsedCommand {
  const text = rawText.trim();
  if (!text.startsWith("/")) {
    throw new CommandParseError("Unknown command. Send /help to see what I can do.");
  }

  const withoutSlash = text.slice(1);
  const [rawCommand, ...rest] = withoutSlash.split(/\s+/);
  const commandBody = (rawCommand ?? "").split("@")[0]?.toLowerCase() ?? ""; // /help@MyBot
  const argsText = rest.join(" ");
  const { positional, keyValues } = splitCommandArgs(argsText);

  switch (commandBody) {
    case "start":
    case "help":
    case "watchlist":
      return { command: commandBody } as SimpleCommand;

    case "link": {
      const token = positional[0] ?? keyValues.token ?? "";
      if (!token) throw new CommandParseError("Usage: /link TOKEN (get it from Settings → Telegram).");
      return { command: "link", token };
    }

    case "price":
    case "addasset":
    case "removeasset": {
      const symbol = resolveSymbol(positional[0] ?? "");
      if (!symbol) {
        throw new CommandParseError(`Usage: /${commandBody} SYMBOL (e.g. ${commandBody} gold)`);
      }
      if (commandBody === "price") {
        return { command: "price", assetSymbol: symbol } as PriceCommand;
      }
      return { command: commandBody, assetSymbol: symbol } as WatchlistCommand;
    }

    case "alerts": {
      const result: AlertsCommand = { command: "alerts" };
      const statusArg = positional[0]?.toLowerCase();
      if (statusArg && ["active", "triggered", "paused", "stopped", "expired", "all"].includes(statusArg)) {
        result.status = statusArg === "all" ? undefined : statusArg.toUpperCase();
        result.assetSymbol = positional[1] ? resolveSymbol(positional[1]) : undefined;
      } else if (statusArg) {
        result.assetSymbol = resolveSymbol(statusArg);
      }
      return result;
    }

    case "create": {
      return parseCreate(positional, keyValues);
    }

    case "stop":
    case "pause":
    case "resume":
    case "delete":
    case "status": {
      const rawId = positional[0] ?? "";
      const cleaned = rawId.replace(/^#/, "").trim();
      if (!cleaned) {
        throw new CommandParseError(`Usage: /${commandBody} ALERT_ID (e.g. /${commandBody} 12)`);
      }
      return { command: commandBody, alertId: cleaned } as IdCommand;
    }

    default:
      throw new CommandParseError(`Unknown command /${commandBody}. Send /help to see what I can do.`);
  }
}

function parseCreate(
  positional: string[],
  keyValues: Record<string, string>,
): CreateCommand {
  const usage =
    'Usage: /create SYMBOL above|below PRICE expiry=2h\nExample: /create gold below 3200 expiry=2h';

  const [rawSymbol, rawCondition, rawPrice] = positional;
  if (!rawSymbol || !rawCondition || !rawPrice) {
    throw new CommandParseError("Missing fields.", usage);
  }

  const symbol = resolveSymbol(rawSymbol);
  if (!/^[A-Z]{2,10}$/.test(symbol)) {
    throw new CommandParseError(`Unknown asset "${rawSymbol}".`, "Supported: XAUUSD (gold), BTCUSD (bitcoin), ETHUSD (ethereum)");
  }

  const condition = rawCondition.toLowerCase().replace(/[^a-z]/g, "");
  if (!["above", "below"].includes(condition)) {
    throw new CommandParseError(`Condition must be "above" or "below".`, usage);
  }

  const price = canonicalPrice(rawPrice.replace(/[,]/g, ""));
  if (!price || price === "0") {
    throw new CommandParseError(`Invalid target price "${rawPrice}".`, "Example: 3200 or 3199.50");
  }

  const expiryRaw = keyValues.expiry;
  if (!expiryRaw) {
    throw new CommandParseError("Expiry is mandatory.", 'Add expiry=2h (or 30m, 6h, 1d, 3d, or a datetime).');
  }
  const expiryAt = parseExpiryValue(expiryRaw);

  let repeatIntervalSeconds: number | null = null;
  if (keyValues.repeat) {
    repeatIntervalSeconds = parseRepeatValue(keyValues.repeat);
  }

  return {
    command: "create",
    assetSymbol: symbol,
    condition: condition.toUpperCase() as "ABOVE" | "BELOW",
    targetPrice: price,
    expiryAt,
    repeatIntervalSeconds,
  };
}

/** Guard re-export so callers can validate symbols without importing internals. */
export { resolveSymbol };
