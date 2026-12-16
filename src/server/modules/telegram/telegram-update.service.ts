import { prisma } from "@/server/lib/prisma";
import { logger } from "@/server/lib/logger";
import { enforceKeyRateLimit } from "@/server/lib/http";
import { formatPrice } from "@/server/lib/decimal";
import {
  createAlert,
  deleteAlert,
  listAlerts,
  pauseAlert,
  resumeAlert,
  stopAlert,
  recordEvent,
} from "../alerts/alerts.service";
import { getAssetWithQuote } from "../assets/assets.service";
import { addAssetToWatchlist, listWatchlist, removeAssetFromWatchlist } from "../watchlist/watchlist.service";
import { getTelegramStatus, linkTelegramAccount } from "./telegram-linking.service";
import { getTelegramTransport } from "./telegram.transport";
import {
  CommandParseError,
  parseCommand,
  type ParsedCommand,
} from "./telegram-parser";
import {
  helpText,
  priceMessage,
  startText,
  usageError,
} from "./telegram-format";

/**
 * Telegram update processing — the same business services as the web API,
 * with identity derived from the verified Telegram link (never from user
 * input). Update ids are deduplicated through a unique-constrained log, so
 * Telegram retries and worker races can never double-process a command.
 */

const log = logger.child({ module: "telegram-updates" });

const COMMANDS_PER_MINUTE = 30;

// ---------------------------------------------------------------------------
// Update shapes (subset of the Bot API we actually use)
// ---------------------------------------------------------------------------

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    chat: { id: number | string };
    from?: { id: number; username?: string; first_name?: string };
    text?: string;
  };
  callback_query?: {
    id: string;
    from: { id: number; username?: string };
    message?: { message_id: number; chat: { id: number | string } };
    data?: string;
  };
}

interface UserContext {
  userId: string;
  chatId: string;
}

// ---------------------------------------------------------------------------
// Deduplication
// ---------------------------------------------------------------------------

/** Returns true when this update_id is processed for the first time. */
async function tryClaimUpdate(updateId: number): Promise<boolean> {
  try {
    await prisma.telegramUpdateLog.create({
      data: { updateId: String(updateId), processedAt: new Date() },
    });
    return true;
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "P2002") return false; // already processed — skip silently
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Identity resolution
// ---------------------------------------------------------------------------

async function findUserContext(chatId: string): Promise<UserContext | null> {
  const account = await prisma.telegramAccount.findUnique({
    where: { telegramChatId: chatId },
  });
  if (!account || !account.isActive) return null;
  return { userId: account.userId, chatId };
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

export async function processTelegramUpdate(update: TelegramUpdate): Promise<{ processed: boolean }> {
  const claimed = await tryClaimUpdate(update.update_id);
  if (!claimed) {
    log.debug("duplicate telegram update skipped", { updateId: update.update_id });
    return { processed: false };
  }

  try {
    if (update.callback_query) {
      await handleCallbackQuery(update.callback_query);
      return { processed: true };
    }
    if (update.message?.text) {
      await handleMessage(update.message);
      return { processed: true };
    }
    log.debug("unsupported telegram update type", { updateId: update.update_id });
    return { processed: false };
  } catch (error) {
    log.error("update processing failed", {
      updateId: update.update_id,
      err: (error as Error).message,
    });
    // Swallow: webhook must return 200 so Telegram does not hammer retries;
    // the dedup log already recorded the update id.
    return { processed: true };
  }
}

async function handleMessage(message: NonNullable<TelegramUpdate["message"]>): Promise<void> {
  const chatId = String(message.chat.id);
  enforceKeyRateLimit("tg-chat", chatId, COMMANDS_PER_MINUTE);

  const context = await findUserContext(chatId);

  let command: ParsedCommand;
  try {
    command = parseCommand(message.text ?? "");
  } catch (error) {
    if (error instanceof CommandParseError) {
      await reply(chatId, error.usageHint ? usageError(error.usageHint) : usageError());
      return;
    }
    throw error;
  }

  // Unlinked chats may only use /link, /start, /help.
  if (!context && !["link", "start", "help"].includes(command.command)) {
    await reply(
      chatId,
      "This chat is not linked to an account yet.\nCreate a token in the dashboard (Settings → Telegram) and send:\n/link YOUR_TOKEN",
    );
    return;
  }

  switch (command.command) {
    case "start":
      await reply(chatId, startText());
      return;
    case "help":
      await reply(chatId, helpText());
      return;

    case "link":
      if (context) {
        await reply(chatId, "This chat is already linked to your account. /help for commands.");
        return;
      }
      await handleLink(chatId, command.token, message.from);
      return;

    case "create":
      await handleCreate(context!, command);
      return;
    case "alerts":
      await handleAlerts(context!);
      return;
    case "stop":
    case "pause":
    case "resume":
    case "delete":
    case "status":
      await handleControl(context!, command);
      return;
    case "watchlist":
      await handleWatchlist(context!);
      return;
    case "addasset":
    case "removeasset":
      await handleWatchlistChange(context!, command);
      return;
    case "price":
      await handlePrice(context!, command.assetSymbol);
      return;
    default:
      await reply(chatId, usageError());
  }
}

async function reply(chatId: string, text: string): Promise<void> {
  const transport = getTelegramTransport();
  const result = await transport.sendMessage(chatId, text);
  if (!result.ok) {
    log.warn("failed to reply", { chatId, error: result.error });
  }
}

// ---------------------------------------------------------------------------
// Command handlers — all business logic delegated to the shared services
// ---------------------------------------------------------------------------

async function handleLink(
  chatId: string,
  token: string,
  from?: { id: number; username?: string; first_name?: string },
): Promise<void> {
  const result = await linkTelegramAccount(token, {
    telegramChatId: chatId,
    telegramUserId: from ? String(from.id) : null,
    telegramUsername: from?.username ?? null,
  });
  await reply(
    chatId,
    [
      "Account linked successfully.",
      "",
      `Welcome${result.userDisplayName ? `, ${result.userDisplayName}` : ""}! You can now create alerts:`,
      "/create gold below 3200 expiry=2h",
    ].join("\n"),
  );
}

interface ControlCommandShape {
  command: "stop" | "pause" | "resume" | "delete" | "status";
  alertId: string;
}

interface WatchlistChangeShape {
  command: "addasset" | "removeasset";
  assetSymbol: string;
}

interface CreateCommandShape {
  assetSymbol: string;
  condition: "ABOVE" | "BELOW";
  targetPrice: string;
  expiryAt: Date;
  repeatIntervalSeconds: number | null;
}

async function handleCreate(
  context: UserContext,
  command: CreateCommandShape,
): Promise<void> {
  const alert = await createAlert(
    context.userId,
    {
      assetSymbol: command.assetSymbol,
      condition: command.condition,
      targetPrice: command.targetPrice,
      expiryAt: command.expiryAt,
      ...(command.repeatIntervalSeconds
        ? { repeatIntervalSeconds: command.repeatIntervalSeconds }
        : {}),
    },
    { via: "telegram" },
  );

  const status = await getTelegramStatus(context.userId);
  const expiryLabel = alert.expiryAt.toISOString().replace("T", " ").slice(0, 16) + " UTC";

  await reply(
    context.chatId,
    [
      "Alert created.",
      "",
      `${alert.asset.symbol} ${alert.condition.toLowerCase()} ${formatPrice(alert.targetPrice)}`,
      `Expires: ${expiryLabel}`,
      `Reminders: every ${Math.round(alert.repeatIntervalSeconds / 60)} min after triggering`,
      "",
      status.linked ? "You'll be notified here as soon as it triggers." : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );
}

async function handleAlerts(context: UserContext): Promise<void> {
  const { items } = await listAlerts(
    context.userId,
    {},
    { page: 1, pageSize: 10 },
  );

  const lines = items.map((alert) => {
    const base = `#${alert.id.slice(-4).toUpperCase()} ${alert.asset.symbol} ${alert.condition.toLowerCase()} ${formatPrice(alert.targetPrice)}`;
    const status =
      alert.status === "TRIGGERED"
        ? "TRIGGERED — reminding"
        : alert.status.toLowerCase();
    return `${base} — ${status}`;
  });

  if (lines.length === 0) {
    await reply(context.chatId, "You have no alerts yet.\n\n/create gold below 3200 expiry=2h");
    return;
  }

  await reply(
    context.chatId,
    ["YOUR ALERTS", "", ...lines].join("\n"),
  );
}

async function handleControl(
  context: UserContext,
  command: ControlCommandShape,
): Promise<void> {
  // Alert ids given by users are short forms (#12 / a1b2). Resolve them.
  const alert = await findAlertByShortId(context.userId, command.alertId);
  if (!alert) {
    await reply(context.chatId, "Alert not found. Send /alerts to see your alerts.");
    return;
  }

  try {
    switch (command.command) {
      case "pause": {
        await pauseAlert(context.userId, alert.id);
        await reply(
          context.chatId,
          `Paused ${alertShort(alert.id)} (${alert.asset.symbol}). Reminders and monitoring are on hold. /resume ${command.alertId} to reactivate.`,
        );
        return;
      }
      case "resume": {
        const updated = await resumeAlert(context.userId, alert.id);
        await reply(
          context.chatId,
          `Resumed ${alertShort(alert.id)} (${alert.asset.symbol}). Status: ${updated.status.toLowerCase()}.`,
        );
        return;
      }
      case "stop": {
        await stopAlert(context.userId, alert.id);
        await reply(
          context.chatId,
          `Stopped ${alertShort(alert.id)} (${alert.asset.symbol}). Reminders ended permanently.`,
        );
        return;
      }
      case "delete": {
        await deleteAlert(context.userId, alert.id);
        await reply(context.chatId, `Deleted ${alertShort(alert.id)} (${alert.asset.symbol}).`);
        return;
      }
      case "status": {
        const events = await prisma.alertEvent.findMany({
          where: { alertId: alert.id },
          orderBy: { createdAt: "desc" },
          take: 6,
        });
        const body = [
          `Alert ${alertShort(alert.id)} — ${alert.asset.symbol}`,
          `Condition: ${alert.condition} ${formatPrice(alert.targetPrice)}`,
          `Status: ${alert.status}`,
          `Expires: ${alert.expiryAt.toISOString().replace("T", " ").slice(0, 16)} UTC`,
          alert.triggeredAt
            ? `Triggered at ${alert.triggerPrice} (${alert.triggeredAt.toISOString().slice(0, 16).replace("T", " ")} UTC)`
            : "Not triggered yet",
          `Reminders: every ${Math.round(alert.repeatIntervalSeconds / 60)} min after triggering`,
          "",
          "Recent activity:",
          ...events.map(
            (event) =>
              `  ${event.createdAt.toISOString().slice(0, 16).replace("T", " ")} ${event.eventType.toLowerCase().replace(/_/g, " ")}`,
          ),
        ].join("\n");
        await reply(context.chatId, body);
        return;
      }
    }
  } catch (error) {
    const message = (error as { message?: string }).message ?? "Command failed.";
    await reply(context.chatId, message);
  }
}

async function handleWatchlist(context: UserContext): Promise<void> {
  const items = await listWatchlist(context.userId);
  if (items.length === 0) {
    await reply(context.chatId, "Your watchlist is empty.\n\n/addasset gold");
    return;
  }
  const lines = await Promise.all(
    items.map(async (item) => {
      const quote = item.asset.latestQuote;
      const priceLabel = quote ? formatPrice(quote.price) : "no data";
      return `• ${item.asset.symbol} — ${priceLabel}`;
    }),
  );
  await reply(context.chatId, ["YOUR WATCHLIST", "", ...lines].join("\n"));
}

async function handleWatchlistChange(
  context: UserContext,
  command: WatchlistChangeShape,
): Promise<void> {
  try {
    if (command.command === "addasset") {
      await addAssetToWatchlist(context.userId, command.assetSymbol);
      await reply(context.chatId, `Added ${command.assetSymbol} to your watchlist.`);
    } else {
      const result = await removeAssetFromWatchlist(context.userId, command.assetSymbol, false);
      if (!result.removed) {
        await reply(
          context.chatId,
          `${command.assetSymbol} still has ${result.activeAlerts} active alert(s). Send /removeasset ${command.assetSymbol} force to remove it from the watchlist anyway (alerts are kept).`,
        );
        return;
      }
      await reply(context.chatId, `Removed ${command.assetSymbol} from your watchlist.`);
    }
  } catch (error) {
    await reply(context.chatId, (error as { message?: string }).message ?? "Command failed.");
  }
}

async function handlePrice(context: UserContext, symbol: string): Promise<void> {
  try {
    const asset = await getAssetWithQuote(symbol, context.userId);
    await reply(context.chatId, priceMessage(asset));
  } catch (error) {
    await reply(context.chatId, (error as { message?: string }).message ?? "Could not fetch the price.");
  }
}

// ---------------------------------------------------------------------------
// Inline keyboard callbacks
// ---------------------------------------------------------------------------

async function handleCallbackQuery(
  callback: NonNullable<TelegramUpdate["callback_query"]>,
): Promise<void> {
  const transport = getTelegramTransport();
  const chatId = String(callback.message?.chat.id ?? callback.from.id);
  const data = callback.data ?? "";
  const [action, rawId] = data.split(":");

  if (!action || !rawId) {
    await transport.answerCallbackQuery(callback.id);
    return;
  }

  const context = await findUserContext(chatId);
  if (!context) {
    await transport.answerCallbackQuery(callback.id, "Chat not linked.");
    return;
  }

  const alert = await findAlertByShortId(context.userId, rawId);
  if (!alert) {
    await transport.answerCallbackQuery(callback.id, "Alert not found.");
    return;
  }

  try {
    switch (action) {
      case "pause": {
        await pauseAlert(context.userId, alert.id);
        await recordEvent(alert.id, "PAUSED", { via: "inline-button" });
        await transport.answerCallbackQuery(callback.id, "Alert paused.");
        await reply(chatId, `Paused ${alertShort(alert.id)} (${alert.asset.symbol}).`);
        return;
      }
      case "stop": {
        await stopAlert(context.userId, alert.id);
        await transport.answerCallbackQuery(callback.id, "Alert stopped.");
        await reply(chatId, `Stopped ${alertShort(alert.id)} (${alert.asset.symbol}). Reminders ended.`);
        return;
      }
      case "details": {
        await transport.answerCallbackQuery(callback.id);
        await handleControl(context, { command: "status", alertId: alert.id.slice(-4) });
        return;
      }
      default:
        await transport.answerCallbackQuery(callback.id);
    }
  } catch (error) {
    await transport.answerCallbackQuery(
      callback.id,
      (error as { message?: string }).message ?? "Action failed.",
    );
  }
}

// ---------------------------------------------------------------------------
// Short-id helpers
// ---------------------------------------------------------------------------

/**
 * Users reference alerts as "#12" / "a1b2" (short id). Resolve against
 * alert ids' suffixes; the lookup is always scoped to the linked user so one
 * user can never act on another user's alerts.
 */
async function findAlertByShortId(userId: string, shortId: string) {
  const cleaned = shortId.replace(/^#/, "").trim().toLowerCase();
  if (!cleaned) return null;

  const alerts = await prisma.alert.findMany({
    where: { userId },
    include: { asset: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  if (cleaned.length >= 4) {
    const bySuffix = alerts.find((alert) => alert.id.toLowerCase().endsWith(cleaned));
    if (bySuffix) return bySuffix;
  }
  // Numeric reference → position in the most recent first (like "#12").
  if (/^\d+$/.test(cleaned)) {
    const index = Number(cleaned) - 1;
    if (index >= 0 && index < alerts.length) return alerts[index];
  }
  return null;
}

function alertShort(id: string): string {
  return `#${id.slice(-4).toUpperCase()}`;
}
