import { env } from "@/server/config/env";
import { prisma } from "@/server/lib/prisma";
import { ok, readJson, withApi, enforceRateLimit, fail } from "@/server/lib/http";
import { sessionUserFromRequest } from "@/server/modules/auth/auth.guard";
import {
  processTelegramUpdate,
  type TelegramUpdate,
} from "@/server/modules/telegram/telegram-update.service";
import { z } from "zod";

/**
 * In-app Bot Simulator (development aid).
 *
 * Only available when TELEGRAM_MODE=simulator (no real bot token configured).
 * It feeds synthetic Telegram updates through the REAL update-processing
 * pipeline — identical parsing, services, and state transitions as the
 * production webhook — so the full link/create/trigger/remind flow can be
 * exercised without a Telegram account.
 */

const DEV_ONLY_MESSAGE = "Bot simulator is only available in simulator mode.";

function simulatorChatId(userId: string): string {
  return `sim-${userId}`;
}

let sequence = 0;
function nextUpdateId(): number {
  sequence = (sequence + 1) % 1000;
  return Date.now() * 1000 + sequence;
}

const bodySchema = z
  .object({
    text: z.string().trim().min(1).max(400).optional(),
    callbackData: z.string().trim().min(1).max(120).optional(),
  })
  .refine((v) => (v.text ? !v.callbackData : Boolean(v.callbackData)), {
    message: "Send either text or callbackData, not both",
  });

/** GET /api/v1/dev/telegram/messages?since=<ISO timestamp> */
export const GET = withApi(async (req) => {
  if (env.TELEGRAM_MODE !== "simulator" || env.isProd) {
    return fail(404, "NOT_FOUND", DEV_ONLY_MESSAGE);
  }
  const user = await sessionUserFromRequest(req);
  const since = new URL(req.url).searchParams.get("since");

  const messages = await prisma.simulatedTelegramMessage.findMany({
    where: {
      chatId: simulatorChatId(user.id),
      ...(since ? { createdAt: { gte: new Date(new Date(since).getTime() - 1000) } } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: 100,
  });

  return ok({
    messages: messages.map((message) => ({
      id: message.id,
      direction: message.direction as "user" | "bot",
      kind: message.kind,
      text: message.text,
      buttons: (() => {
        try {
          return message.payload
            ? (JSON.parse(message.payload) as Array<Array<{ text: string; callbackData: string }>>)
            : null;
        } catch {
          return null;
        }
      })(),
      createdAt: message.createdAt.toISOString(),
    })),
  });
});

/** POST /api/v1/dev/telegram/messages — send a message/button as the user */
export const POST = withApi(async (req) => {
  if (env.TELEGRAM_MODE !== "simulator" || env.isProd) {
    return fail(404, "NOT_FOUND", DEV_ONLY_MESSAGE);
  }
  const user = await sessionUserFromRequest(req);
  enforceRateLimit(req, "dev:simulator", 60);
  const body = await readJson(req, bodySchema);

  const chatId = simulatorChatId(user.id);

  // Show the user's own message in the simulated chat transcript.
  if (body.text) {
    await prisma.simulatedTelegramMessage.create({
      data: { chatId, direction: "user", kind: "message", text: body.text },
    });
  }

  const update: TelegramUpdate = body.text
    ? {
        update_id: nextUpdateId(),
        message: {
          message_id: nextUpdateId() % 1_000_000,
          chat: { id: chatId },
          from: { id: 0, username: user.name, first_name: user.name },
          text: body.text,
        },
      }
    : {
        update_id: nextUpdateId(),
        callback_query: {
          id: String(nextUpdateId()),
          from: { id: 0, username: user.name },
          message: { message_id: 1, chat: { id: chatId } },
          data: body.callbackData,
        },
      };

  const { processed } = await processTelegramUpdate(update);
  return ok({ processed });
});
