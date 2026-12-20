import { beforeEach, describe, expect, it } from "vitest";
import { cleanDatabase } from "../helpers/db";
import { env } from "@/server/config/env";

/**
 * HTTP-level integration tests — route handlers are plain
 * `(Request, ctx) => Promise<Response>` functions, so they can be invoked
 * directly with constructed Requests (no running server needed).
 */

const BASE = "http://localhost";

function jsonRequest(path: string, method: string, body?: unknown, cookie?: string): Request {
  return new Request(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function cookieFrom(response: Response): string {
  const raw = response.headers.get("set-cookie");
  if (!raw) return "";
  return raw
    .split(/,(?=[^;]+=)/)
    .map((part) => part.split(";")[0])
    .join("; ");
}

const { POST: registerRoute } = await import("@/app/api/v1/auth/register/route");
const { POST: loginRoute } = await import("@/app/api/v1/auth/login/route");
const { POST: logoutRoute } = await import("@/app/api/v1/auth/logout/route");
const { GET: meRoute } = await import("@/app/api/v1/auth/me/route");
const { POST: alertRoute } = await import("@/app/api/v1/alerts/route");
const { POST: webhookRoute } = await import("@/app/api/v1/telegram/webhook/route");
const { GET: healthRoute } = await import("@/app/api/v1/health/route");
const { GET: assetsRoute } = await import("@/app/api/v1/assets/route");

describe("HTTP route contracts", () => {
  beforeEach(async () => {
    await cleanDatabase();
  });

  it("register → login → me → logout with consistent envelopes + cookies", async () => {
    const registerResponse = await registerRoute(
      jsonRequest("/api/v1/auth/register", "POST", {
        email: "route@test.dev",
        password: "password123",
        name: "Router",
      }),
    );
    expect(registerResponse.status).toBe(200);
    const registerBody = (await registerResponse.json()) as { ok: boolean; data: { email: string } };
    expect(registerBody.ok).toBe(true);
    expect(registerBody.data.email).toBe("route@test.dev");

    const cookie = cookieFrom(registerResponse);
    expect(cookie).toContain(env.SESSION_COOKIE_NAME);

    // GET /auth/me with the session cookie
    const meResponse = await meRoute(jsonRequest("/api/v1/auth/me", "GET", undefined, cookie));
    const meBody = (await meResponse.json()) as { ok: boolean; data: { email: string } };
    expect(meResponse.status).toBe(200);
    expect(meBody.data.email).toBe("route@test.dev");

    // without a cookie → 401
    const anonymous = await meRoute(jsonRequest("/api/v1/auth/me", "GET"));
    expect(anonymous.status).toBe(401);

    // login wrong password → 401 error envelope
    const badLogin = await loginRoute(
      jsonRequest("/api/v1/auth/login", "POST", { email: "route@test.dev", password: "nope" }),
    );
    expect(badLogin.status).toBe(401);
    const badBody = (await badLogin.json()) as { ok: boolean; error: { code: string } };
    expect(badBody.ok).toBe(false);
    expect(badBody.error.code).toBe("UNAUTHORIZED");

    // create an alert through the route with the session
    const alertResponse = await alertRoute(
      jsonRequest(
        "/api/v1/alerts",
        "POST",
        {
          assetSymbol: "XAUUSD",
          condition: "BELOW",
          targetPrice: "3200",
          expiryAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
        cookie,
      ),
    );
    expect(alertResponse.status).toBe(200);
    const alertBody = (await alertResponse.json()) as { ok: boolean; data: { status: string } };
    expect(alertBody.data.status).toBe("ACTIVE");

    // invalid payload → 400 with validation issues
    const invalid = await alertRoute(
      jsonRequest(
        "/api/v1/alerts",
        "POST",
        {
          assetSymbol: "XAUUSD",
          condition: "BELOW",
          targetPrice: "not-a-number",
          expiryAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
        cookie,
      ),
    );
    expect(invalid.status).toBe(400);

    // logout clears the session
    const logoutResponse = await logoutRoute(
      jsonRequest("/api/v1/auth/logout", "POST", undefined, cookie),
    );
    expect(logoutResponse.status).toBe(200);
    const afterLogout = await meRoute(jsonRequest("/api/v1/auth/me", "GET", undefined, cookie));
    expect(afterLogout.status).toBe(401);
  });

  it("webhook rejects requests without the correct secret", async () => {
    const noSecret = await webhookRoute(
      jsonRequest("/api/v1/telegram/webhook", "POST", { update_id: 1 }),
    );
    expect(noSecret.status).toBe(403);

    const wrongSecret = await webhookRoute(
      new Request(`${BASE}/api/v1/telegram/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-bot-api-secret-token": "wrong-secret",
        },
        body: JSON.stringify({ update_id: 1 }),
      }),
    );
    expect(wrongSecret.status).toBe(403);
  });

  it("webhook accepts a properly signed update (deduplicated)", async () => {
    const signed = (updateId: number) =>
      new Request(`${BASE}/api/v1/telegram/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-bot-api-secret-token": String(env.TELEGRAM_WEBHOOK_SECRET),
        },
        body: JSON.stringify({ update_id: updateId, message: { message_id: 1, chat: { id: 55555 }, text: "/help" } }),
      });

    const first = await webhookRoute(signed(4242));
    expect(first.status).toBe(200);
    const body = (await first.json()) as { ok: boolean; data: { processed: boolean } };
    expect(body.data.processed).toBe(true);

    // Telegram retry of the same update_id → processed=false, no double work
    const retry = await webhookRoute(signed(4242));
    expect(retry.status).toBe(200);
    const retryBody = (await retry.json()) as { ok: boolean; data: { processed: boolean } };
    expect(retryBody.data.processed).toBe(false);
  });

  it("health endpoint reports database status", async () => {
    const response = await healthRoute();
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; status: string; checks: { database: { ok: boolean } } };
    expect(body.ok).toBe(true);
    expect(body.checks.database.ok).toBe(true);
  });

  it("assets endpoint requires authentication and returns seeded assets", async () => {
    const anonymous = await assetsRoute(jsonRequest("/api/v1/assets", "GET"));
    expect(anonymous.status).toBe(401);

    const registerResponse = await registerRoute(
      jsonRequest("/api/v1/auth/register", "POST", {
        email: "assets@test.dev",
        password: "password123",
        name: "Assetter",
      }),
    );
    const cookie = cookieFrom(registerResponse);

    const response = await assetsRoute(jsonRequest("/api/v1/assets", "GET", undefined, cookie));
    const body = (await response.json()) as { ok: boolean; data: Array<{ symbol: string }> };
    expect(body.ok).toBe(true);
    expect(body.data.map((asset) => asset.symbol).sort()).toEqual([
      "AUDUSD",
      "BTCUSD",
      "ETHUSD",
      "EURUSD",
      "GBPUSD",
      "USDJPY",
      "XAUUSD",
    ]);
  });
});
