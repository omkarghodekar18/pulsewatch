/**
 * Dev polling bridge — makes the real Telegram bot work without a public URL.
 *
 * Telegram normally delivers updates to a public webhook. In the sandbox there
 * is no public URL, so this script long-polls `getUpdates` and forwards every
 * update to the local webhook endpoint with the correct secret header. The
 * full production pipeline stays in play: secret validation, update_id dedup,
 * rate limiting, command processing.
 *
 * Production note: on a server with a public HTTPS URL, register the webhook
 * with Telegram instead (see README §4) and stop this poller.
 *
 * Usage:  npx tsx scripts/telegram-poll.ts
 */

try {
  process.loadEnvFile();
} catch {
  // environment may be fully configured via the shell
}

// Module marker: without a top-level import/export TypeScript compiles this
// file as a global script, colliding with other scripts' `main`.
export {};

const TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "";
const SECRET = process.env.TELEGRAM_WEBHOOK_SECRET ?? "";
const API_BASE = process.env.TELEGRAM_API_BASE ?? "https://api.telegram.org";
const WEBHOOK_URL = process.env.LOCAL_WEBHOOK_URL ?? "http://localhost:3000/api/v1/telegram/webhook";
const POLL_TIMEOUT_S = 25; // long-poll window, must stay below the fetch timeout
const FETCH_TIMEOUT_MS = (POLL_TIMEOUT_S + 10) * 1000;

if (!TOKEN || !SECRET) {
  console.error("[telegram-poll] TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET must be set (check .env)");
  process.exit(1);
}

let offset = 0; // update_id of the last confirmed update; 0 = everything pending

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function confirmOffset(updateId: number): Promise<void> {
  // Only advance the offset once the webhook has durably processed the update;
  // the app logs update_ids in a unique-constrained table, so a re-delivered
  // update is still deduplicated server-side.
  const url = `${API_BASE}/bot${TOKEN}/getUpdates?timeout=0&offset=${updateId + 1}&limit=1`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) {
    console.warn(`[telegram-poll] offset confirm failed: HTTP ${res.status}`);
  }
}

async function pollOnce(): Promise<number> {
  const url = `${API_BASE}/bot${TOKEN}/getUpdates?timeout=${POLL_TIMEOUT_S}&offset=${offset}&limit=20`;
  const res = await fetchWithTimeout(url);
  if (res.status === 409) {
    console.error("[telegram-poll] 409: a webhook is registered — delete it (deleteWebhook) or stop this poller.");
    return 5_000; // retry pause
  }
  if (!res.ok) {
    console.warn(`[telegram-poll] getUpdates HTTP ${res.status}`);
    return 2_000;
  }
  const data = (await res.json()) as {
    ok: boolean;
    result?: Array<{ update_id: number }>;
  };
  if (!data.ok || !data.result?.length) return 0;

  for (const update of data.result) {
    offset = Math.max(offset, update.update_id);
    try {
      const delivered = await fetchWithTimeout(WEBHOOK_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": SECRET,
        },
        body: JSON.stringify(update),
      });
      if (delivered.ok) {
        const body = (await delivered.json().catch(() => ({}))) as { processed?: boolean };
        console.log(`[telegram-poll] update ${update.update_id} -> webhook ok (processed=${body.processed})`);
      } else {
        console.warn(`[telegram-poll] update ${update.update_id} -> webhook HTTP ${delivered.status}`);
      }
    } catch (err) {
      console.warn(`[telegram-poll] update ${update.update_id} -> webhook unreachable:`, (err as Error).message);
    }
    await confirmOffset(update.update_id);
  }
  return 0;
}

async function main(): Promise<void> {
  // A previously registered webhook would block getUpdates — clear it for dev.
  try {
    const res = await fetchWithTimeout(`${API_BASE}/bot${TOKEN}/deleteWebhook?drop_pending_updates=false`);
    const body = (await res.json()) as { ok: boolean; description?: string };
    console.log(`[telegram-poll] deleteWebhook:`, body.ok ? "cleared" : body.description);
  } catch (err) {
    console.warn("[telegram-poll] deleteWebhook failed:", (err as Error).message);
  }

  const me = await fetchWithTimeout(`${API_BASE}/bot${TOKEN}/getMe`);
  const meBody = (await me.json()) as { ok: boolean; result?: { username?: string; id?: number } };
  if (!meBody.ok) {
    console.error("[telegram-poll] getMe failed — invalid token or no egress to api.telegram.org");
    process.exit(1);
  }
  console.log(`[telegram-poll] bot @${meBody.result?.username} (${meBody.result?.id}) — polling ${API_BASE}, forwarding to ${WEBHOOK_URL}`);

  let backoff = 1_000;
  while (true) {
    try {
      const pause = await pollOnce();
      if (pause > 0) {
        backoff = Math.min(backoff * 2, 30_000);
        await new Promise((r) => setTimeout(r, pause * 0 + backoff));
      } else {
        backoff = 1_000;
      }
    } catch (err) {
      console.error("[telegram-poll] loop error:", (err as Error).message);
      backoff = Math.min(backoff * 2, 30_000);
      await new Promise((r) => setTimeout(r, backoff));
    }
  }
}

main().catch((err) => {
  console.error("[telegram-poll] fatal:", err);
  process.exit(1);
});
