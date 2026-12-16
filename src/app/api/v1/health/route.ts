import { NextResponse } from "next/server";
import { prisma } from "@/server/lib/prisma";
import { env } from "@/server/config/env";


/**
 * GET /api/v1/health — infrastructure health (no auth, no sensitive data).
 * Used by PM2/nginx/uptime monitors.
 */
export async function GET() {
  const checks: Record<string, { ok: boolean; detail?: string }> = {};

  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = { ok: true };
  } catch (error) {
    checks.database = { ok: false, detail: (error as Error).message };
  }

  const telegramConfigured = env.TELEGRAM_MODE === "api" ? Boolean(env.TELEGRAM_BOT_TOKEN) : true;
  checks.telegram = { ok: telegramConfigured };

  const allOk = Object.values(checks).every((check) => check.ok);

  return NextResponse.json(
    {
      ok: allOk,
      status: allOk ? "healthy" : "degraded",
      service: env.APP_NAME,
      time: new Date().toISOString(),
      checks,
    },
    { status: allOk ? 200 : 503 },
  );
}
