import { env } from "@/server/config/env";
import { logger } from "@/server/lib/logger";
import { prisma } from "@/server/lib/prisma";

/**
 * Telegram transport abstraction.
 *
 *  - HttpTelegramTransport  — real Bot API via api.telegram.org (TELEGRAM_MODE=api)
 *  - SimulatorTransport     — writes to `simulated_telegram_messages` so the
 *                             in-app Bot Simulator can display them
 *                             (TELEGRAM_MODE=simulator, dev only)
 *
 * The notification worker and command handlers only ever see the interface,
 * so both modes exercise identical business logic.
 */

const log = logger.child({ module: "telegram-transport" });

export interface InlineButton {
  text: string;
  callbackData: string;
}

export interface SendMessageResult {
  ok: boolean;
  messageId?: number;
  error?: string;
}

export interface TelegramTransport {
  readonly mode: "api" | "simulator";
  sendMessage(
    chatId: string,
    text: string,
    options?: { inlineButtons?: InlineButton[][] },
  ): Promise<SendMessageResult>;
  answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// Real Bot API transport
// ---------------------------------------------------------------------------

class HttpTelegramTransport implements TelegramTransport {
  readonly mode = "api" as const;

  private async call<T>(method: string, body: Record<string, unknown>): Promise<{ ok: boolean; result?: T; description?: string }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), env.TELEGRAM_SEND_TIMEOUT_MS);
    try {
      const response = await fetch(`${env.TELEGRAM_API_BASE}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        result?: T;
        description?: string;
      };
      if (!response.ok || !data.ok) {
        return { ok: false, description: data.description ?? `HTTP ${response.status}` };
      }
      return { ok: true, result: data.result };
    } catch (err) {
      return { ok: false, description: (err as Error).message };
    } finally {
      clearTimeout(timeout);
    }
  }

  async sendMessage(
    chatId: string,
    text: string,
    options?: { inlineButtons?: InlineButton[][] },
  ): Promise<SendMessageResult> {
    const body: Record<string, unknown> = {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    };
    if (options?.inlineButtons?.length) {
      body.reply_markup = {
        inline_keyboard: options.inlineButtons.map((row) =>
          row.map((button) => ({ text: button.text, callback_data: button.callbackData })),
        ),
      };
    }

    const result = await this.call<{ message_id: number }>("sendMessage", body);
    if (!result.ok) {
      // A failed request must never look like a successful delivery.
      log.warn("sendMessage failed", { chatId, description: result.description });
      return { ok: false, error: result.description };
    }
    return { ok: true, messageId: result.result?.message_id };
  }

  async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
    await this.call("answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {}),
    });
  }
}

// ---------------------------------------------------------------------------
// Simulator transport (dev only)
// ---------------------------------------------------------------------------

class SimulatorTransport implements TelegramTransport {
  readonly mode = "simulator" as const;

  async sendMessage(
    chatId: string,
    text: string,
    options?: { inlineButtons?: InlineButton[][] },
  ): Promise<SendMessageResult> {
    await prisma.simulatedTelegramMessage.create({
      data: {
        chatId,
        direction: "bot",
        text,
        payload: options?.inlineButtons ? JSON.stringify(options.inlineButtons) : null,
      },
    });
    return { ok: true, messageId: Date.now() };
  }

  async answerCallbackQuery(): Promise<void> {
    // no-op in the simulator
  }
}

class DisabledTransport implements TelegramTransport {
  readonly mode = "simulator" as const;
  async sendMessage(): Promise<SendMessageResult> {
    return { ok: false, error: "Telegram is disabled (TELEGRAM_MODE=disabled)" };
  }
  async answerCallbackQuery(): Promise<void> {}
}

let transport: TelegramTransport | null = null;

export function getTelegramTransport(): TelegramTransport {
  if (!transport) {
    if (env.TELEGRAM_MODE === "api") {
      transport = new HttpTelegramTransport();
    } else if (env.TELEGRAM_MODE === "simulator") {
      transport = new SimulatorTransport();
    } else {
      transport = new DisabledTransport();
    }
  }
  return transport;
}

/** Test seam: inject a mock transport. */
export function setTelegramTransport(mock: TelegramTransport | null): void {
  transport = mock;
}
