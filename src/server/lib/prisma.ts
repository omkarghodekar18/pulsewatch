import { PrismaClient } from "@prisma/client";

/**
 * Shared PrismaClient singleton. In Next.js dev, hot reload would otherwise
 * spawn a new client per module instance and exhaust SQLite connection pools.
 */

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    log:
      process.env.NODE_ENV === "development"
        ? ["warn", "error"]
        : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export type Prisma = PrismaClient;
