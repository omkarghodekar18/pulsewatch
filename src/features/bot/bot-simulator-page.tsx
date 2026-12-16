"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Info, Loader2, Send, Terminal } from "lucide-react";
import { api, ApiClientError } from "@/lib/api";
import { POLL_INTERVALS } from "@/shared/constants";
import { PageHeader } from "@/components/common/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface SimMessage {
  id: string;
  direction: "user" | "bot";
  kind: string;
  text: string;
  buttons: Array<Array<{ text: string; callbackData: string }>> | null;
  createdAt: string;
}

const QUICK_COMMANDS = ["/help", "/alerts", "/price gold", "/watchlist"];

export function BotSimulatorPage() {
  const [messages, setMessages] = useState<SimMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const seenIds = useRef(new Set<string>());
  const cursorRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const mergeMessages = useCallback((incoming: SimMessage[]) => {
    if (incoming.length === 0) return;

    // Dedupe against the seen-id set OUTSIDE the state updater (updaters must
    // stay pure — StrictMode double-invocation would otherwise poison the set
    // without committing the messages).
    const fresh = incoming.filter((message) => !seenIds.current.has(message.id));
    for (const message of fresh) {
      seenIds.current.add(message.id);
    }
    if (fresh.length > 0) {
      setMessages((current) => [...current, ...fresh]);
    }
    cursorRef.current = incoming[incoming.length - 1]!.createdAt;
  }, []);

  const poll = useCallback(async () => {
    try {
      const query = cursorRef.current
        ? `?since=${encodeURIComponent(cursorRef.current)}`
        : "";
      const result = await api.get<{ messages: SimMessage[] }>(
        `/api/v1/dev/telegram/messages${query}`,
      );
      setUnavailable(false);
      mergeMessages(result.messages);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 404) {
        setUnavailable(true);
      }
    } finally {
      setLoading(false);
    }
  }, [mergeMessages]);

  useEffect(() => {
    const run = () => void poll();
    run();
    const timer = setInterval(run, POLL_INTERVALS.botSimulator);
    return () => clearInterval(timer);
  }, [poll]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  const send = async (text?: string) => {
    const value = (text ?? input).trim();
    if (!value) return;
    setSending(true);
    setInput("");
    try {
      await api.post("/api/v1/dev/telegram/messages", { text: value });
      await poll();
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Failed to send");
      setInput(value);
    } finally {
      setSending(false);
    }
  };

  const sendCallback = async (callbackData: string) => {
    setSending(true);
    try {
      await api.post("/api/v1/dev/telegram/messages", { callbackData });
      await poll();
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Action failed");
    } finally {
      setSending(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Bot Simulator"
        description="A development tool: chat with the Telegram bot's real command pipeline without a Telegram account."
      />

      <Card className="gap-0">
        <CardHeader className="border-b border-border pb-4">
          <CardTitle className="flex items-center gap-2 text-sm font-medium">
            <Terminal className="size-4 text-muted-foreground" aria-hidden />
            Simulated Telegram chat
          </CardTitle>
          <CardDescription>
            Every message goes through the same update-processing service,
            command parser and business logic as the production webhook.
          </CardDescription>
        </CardHeader>

        {unavailable ? (
          <CardContent className="py-14">
            <div className="mx-auto flex max-w-md flex-col items-center gap-3 text-center">
              <Info className="size-5 text-muted-foreground" aria-hidden />
              <p className="text-[13px] text-muted-foreground">
                The simulator is only available when <code>TELEGRAM_MODE=simulator</code> (e.g. local
                development without a bot token). Configure{" "}
                <code>TELEGRAM_BOT_TOKEN</code> and <code>TELEGRAM_WEBHOOK_SECRET</code> to use the
                real bot.
              </p>
            </div>
          </CardContent>
        ) : (
          <>
            <div
              ref={scrollRef}
              className="h-[440px] space-y-3 overflow-y-auto p-4 sm:p-5"
              role="log"
              aria-label="Simulated bot conversation"
            >
              {loading && messages.length === 0 ? (
                <div className="flex h-full items-center justify-center text-muted-foreground">
                  <Loader2 className="size-5 animate-spin" aria-hidden />
                </div>
              ) : messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                  <p className="text-[13px] text-muted-foreground">
                    This is your bot chat. Link your account first:
                  </p>
                  <code className="rounded-md bg-muted px-2.5 py-1 text-xs">
                    /link YOUR_TOKEN (Settings → Telegram)
                  </code>
                  <p className="mt-2 text-[12px] text-muted-foreground">
                    Then try: <code>/help</code>, <code>/price gold</code>,{" "}
                    <code>/create gold below 3200 expiry=30m</code>
                  </p>
                </div>
              ) : (
                messages.map((message) => (
                  <div
                    key={message.id}
                    className={cn(
                      "flex",
                      message.direction === "user" ? "justify-end" : "justify-start",
                    )}
                  >
                    <div
                      className={cn(
                        "max-w-[85%] whitespace-pre-wrap break-words rounded-xl px-3.5 py-2.5 text-[12.5px] leading-relaxed",
                        message.direction === "user"
                          ? "bg-primary text-primary-foreground"
                          : "border border-border bg-secondary text-foreground",
                      )}
                    >
                      {message.text}
                      {message.direction === "bot" && message.buttons && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {message.buttons.flat().map((button) => (
                            <button
                              key={button.callbackData}
                              type="button"
                              onClick={() => void sendCallback(button.callbackData)}
                              className="rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-1 text-[11.5px] text-primary transition-colors hover:bg-primary/15"
                            >
                              {button.text}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="border-t border-border p-3 sm:p-4">
              <div className="mb-2.5 flex flex-wrap gap-1.5">
                {QUICK_COMMANDS.map((command) => (
                  <button
                    key={command}
                    type="button"
                    onClick={() => void send(command)}
                    className="rounded-md border border-border px-2 py-1 text-[11.5px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                  >
                    {command}
                  </button>
                ))}
              </div>
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void send();
                }}
              >
                <Input
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  placeholder="/create gold below 3200 expiry=30m"
                  aria-label="Message the bot"
                  className="font-mono text-[12.5px]"
                />
                <Button type="submit" size="icon" disabled={sending || !input.trim()} aria-label="Send">
                  {sending ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                  ) : (
                    <Send className="size-4" aria-hidden />
                  )}
                </Button>
              </form>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
