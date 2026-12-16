import { prisma } from "@/server/lib/prisma";
import { logger } from "@/server/lib/logger";

import type { WorkerName } from "./runtime";

/**
 * Worker heartbeats — the dashboard shows "provider connection status" and
 * worker health straight from these DB rows.
 */

const log = logger.child({ module: "heartbeat" });

export async function writeHeartbeat(
  name: WorkerName,
  status: "ok" | "error",
  detail?: string,
): Promise<void> {
  const now = new Date();
  try {
    await prisma.workerHeartbeat.upsert({
      where: { id: name },
      create: {
        id: name,
        status,
        detail: detail ?? null,
        lastRunAt: now,
        lastOkAt: status === "ok" ? now : null,
      },
      update: {
        status,
        detail: detail ?? null,
        lastRunAt: now,
        ...(status === "ok" ? { lastOkAt: now } : {}),
      },
    });
  } catch (error) {
    log.warn("heartbeat write failed", { name, err: (error as Error).message });
  }
}
