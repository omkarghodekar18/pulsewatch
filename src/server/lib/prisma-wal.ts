import { prisma } from "@/server/lib/prisma";
import { logger } from "@/server/lib/logger";
import { env } from "@/server/config/env";

/**
 * SQLite WAL mode — set once at worker startup. WAL allows the embedded web
 * process and worker processes to share the dev database with far fewer
 * SQLITE_BUSY errors. (PostgreSQL/Supabase in production needs none of this.)
 */

let done = false;

export async function enableSqliteWal(): Promise<void> {
  if (done || !env.DATABASE_URL.startsWith("file:")) return;
  try {
    await prisma.$executeRawUnsafe("PRAGMA journal_mode=WAL;");
    logger.info("sqlite journal_mode=WAL enabled");
  } catch (error) {
    logger.warn("sqlite WAL pragma failed", { err: (error as Error).message });
  }
  done = true;
}
