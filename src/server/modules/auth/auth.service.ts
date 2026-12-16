import { env } from "@/server/config/env";
import { prisma } from "@/server/lib/prisma";
import { logger } from "@/server/lib/logger";
import { generateToken, hashPassword, sha256, verifyPassword } from "@/server/lib/crypto";
import { conflict, unauthorized, badRequest } from "@/server/lib/errors";
import type { Prisma, User } from "@prisma/client";
import type { RegisterInput } from "./auth.schemas";

/**
 * Authentication service — custom credentials auth with Node scrypt hashing
 * and opaque session tokens (SHA-256 hashed at rest). Every protected
 * endpoint derives the user from the session, never from request bodies.
 */

const log = logger.child({ module: "auth" });

// ---------------------------------------------------------------------------
// Registration / login / logout
// ---------------------------------------------------------------------------

export async function register(input: RegisterInput): Promise<{ user: User; sessionToken: string }> {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw conflict("An account with this email already exists");
  }

  const passwordHash = await hashPassword(input.password);
  const user = await prisma.user.create({
    data: { email, name: input.name.trim(), passwordHash },
  });

  const sessionToken = await createSession(user.id);
  log.info("user registered", { userId: user.id });
  return { user, sessionToken };
}

export async function login(email: string, password: string): Promise<{ user: User; sessionToken: string }> {
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  // Constant-ish behavior for unknown users to avoid user enumeration timing.
  const hash = user?.passwordHash ?? "scrypt$16384$8$1$00$00";
  const valid = await verifyPassword(password, hash);
  if (!user || !valid) {
    throw unauthorized("Invalid email or password");
  }

  const sessionToken = await createSession(user.id);
  log.info("user logged in", { userId: user.id });
  return { user, sessionToken };
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

export async function createSession(userId: string): Promise<string> {
  const token = generateToken(32);
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 3_600_000);

  await prisma.session.create({
    data: { userId, tokenHash: sha256(token), expiresAt },
  });

  // Opportunistic cleanup of expired sessions.
  await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => undefined);

  return token;
}

export async function getUserBySessionToken(token: string | null): Promise<User | null> {
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: true },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() < Date.now()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  return session.user;
}

export async function logout(token: string | null): Promise<void> {
  if (!token) return;
  await prisma.session.deleteMany({ where: { tokenHash: sha256(token) } });
}

// ---------------------------------------------------------------------------
// Password reset
// ---------------------------------------------------------------------------

/**
 * Create a one-time reset token. Email delivery is intentionally pluggable —
 * in local development (DEV_EXPOSE_PASSWORD_RESET_TOKEN=true, non-production)
 * the token is returned so the flow is testable without an SMTP transport.
 * Production deployments should wire a mail transport and keep it hidden.
 */
export async function requestPasswordReset(
  email: string,
): Promise<{ token?: string }> {
  const user = await prisma.user.findUnique({ where: { email } });

  if (!user) {
    log.info("password reset requested for unknown email", { emailHash: sha256(email).slice(0, 8) });
    return {};
  }

  const token = generateToken(32);
  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + env.PASSWORD_RESET_TTL_MINUTES * 60_000),
    },
  });

  log.info("password reset token created", { userId: user.id });

  if (!env.isProd && env.DEV_EXPOSE_PASSWORD_RESET_TOKEN) {
    return { token };
  }
  return {};
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: sha256(token) },
  });

  if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
    throw badRequest("This reset link is invalid or has expired. Request a new one.");
  }

  const passwordHash = await hashPassword(newPassword);

  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    });
    await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash },
    });
    // Force re-login everywhere after a password change.
    await tx.session.deleteMany({ where: { userId: record.userId } });
  });

  log.info("password reset completed", { userId: record.userId });
}

// ---------------------------------------------------------------------------
// Profile / preferences
// ---------------------------------------------------------------------------

export async function updatePreferences(
  userId: string,
  patch: { name?: string; themePreference?: "dark" | "light"; defaultRepeatIntervalSeconds?: number },
): Promise<User> {
  const data: Prisma.UserUpdateInput = {};
  if (patch.name !== undefined) data.name = patch.name;
  if (patch.themePreference !== undefined) data.themePreference = patch.themePreference;
  if (patch.defaultRepeatIntervalSeconds !== undefined) {
    data.defaultRepeatIntervalSeconds = patch.defaultRepeatIntervalSeconds;
  }

  return prisma.user.update({
    where: { id: userId },
    data,
  });
}

/** Require a user from a session token — throws 401 when absent. */
export async function requireUser(token: string | null): Promise<User> {
  const user = await getUserBySessionToken(token);
  if (!user) throw unauthorized();
  return user;
}
