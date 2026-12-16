import { ok } from "@/server/lib/http";
import { env } from "@/server/config/env";
import { APP_NAME } from "@/shared/constants";

/**
 * GET /api/v1/config — non-sensitive client bootstrap info (no auth).
 * The Bot Simulator page uses this to decide whether to show itself.
 */
export async function GET() {
  return ok({
    appName: env.APP_NAME || APP_NAME,
    telegramMode: env.TELEGRAM_MODE,
    simulatedPrices: env.ENABLE_SIMULATED_PRICES,
  });
}
