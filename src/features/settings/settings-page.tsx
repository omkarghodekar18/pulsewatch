"use client";

import { useState } from "react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Check, Copy, Link2, Link2Off, Loader2, MessageSquareCode, Moon, Sun } from "lucide-react";
import { formatDistanceToNowStrict } from "date-fns";
import { usePoll } from "@/hooks/use-poll";
import { useSession } from "@/hooks/use-session";
import { api, ApiClientError } from "@/lib/api";
import { REPEAT_PRESETS } from "@/shared/constants";
import type { UserDto } from "@/shared/types";
import { PageHeader } from "@/components/common/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDateTime } from "@/lib/format";

interface TelegramStatus {
  mode: "api" | "simulator" | "disabled";
  linked: boolean;
  telegramUsername: string | null;
  linkedAt: string | null;
}

export function SettingsPage() {
  const { user, setUser, logout } = useSession();
  const { theme, setTheme } = useTheme();
  const { data: telegram, refresh: refreshTelegram } = usePoll<TelegramStatus>(
    () => api.get<TelegramStatus>("/api/v1/telegram/status"),
    null,
  );

  const [name, setName] = useState(user?.name ?? "");
  const [savingProfile, setSavingProfile] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [linkToken, setLinkToken] = useState<{ token: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const saveProfile = async (patch: Record<string, unknown>) => {
    setSavingProfile(true);
    try {
      const updated = await api.patch<UserDto>("/api/v1/auth/me", patch);
      setUser(updated);
      toast.success("Saved");
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Could not save");
    } finally {
      setSavingProfile(false);
    }
  };

  const generateToken = async () => {
    setGenerating(true);
    setCopied(false);
    try {
      const result = await api.post<{ token: string; expiresAt: string }>(
        "/api/v1/telegram/link-token",
      );
      setLinkToken(result);
      toast.success("Token generated — send it to the bot within 30 minutes");
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Could not generate token");
    } finally {
      setGenerating(false);
    }
  };

  const unlink = async () => {
    try {
      await api.post("/api/v1/telegram/unlink");
      setLinkToken(null);
      toast.success("Telegram unlinked");
      await refreshTelegram();
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Could not unlink");
    }
  };

  const copyToken = async () => {
    if (!linkToken) return;
    try {
      await navigator.clipboard.writeText(`/link ${linkToken.token}`);
      setCopied(true);
      toast.success("Copied — paste it into the bot chat");
    } catch {
      toast.error("Copy failed — select the text manually");
    }
  };

  const themeIsDark = theme !== "light";

  return (
    <div>
      <PageHeader title="Settings" description="Profile, defaults, theme and Telegram connection." />

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Profile */}
        <Card className="gap-0">
          <CardHeader className="border-b border-border pb-4">
            <CardTitle className="text-sm font-medium">Profile</CardTitle>
            <CardDescription>Your account details.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 p-5">
            <div className="space-y-2">
              <Label htmlFor="settings-name">Name</Label>
              <Input id="settings-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-email">Email</Label>
              <Input id="settings-email" value={user?.email ?? ""} disabled />
            </div>
            <Button
              size="sm"
              disabled={savingProfile || name === user?.name || !name.trim()}
              onClick={() => void saveProfile({ name: name.trim() })}
            >
              {savingProfile && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Save profile
            </Button>
          </CardContent>
        </Card>

        {/* Preferences */}
        <Card className="gap-0">
          <CardHeader className="border-b border-border pb-4">
            <CardTitle className="text-sm font-medium">Preferences</CardTitle>
            <CardDescription>Applied to new alerts and the dashboard look.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5 p-5">
            <div className="space-y-2">
              <Label htmlFor="default-repeat">Default reminder interval</Label>
              <Select
                value={String(user?.defaultRepeatIntervalSeconds ?? 60)}
                onValueChange={(value) => void saveProfile({ defaultRepeatIntervalSeconds: Number(value) })}
              >
                <SelectTrigger id="default-repeat" className="max-w-52">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REPEAT_PRESETS.map((preset) => (
                    <SelectItem key={preset.value} value={String(preset.value)}>
                      {preset.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                After an alert triggers, Telegram reminders repeat at this interval.
              </p>
            </div>

            <Separator />

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                {themeIsDark ? (
                  <Moon className="size-4 text-muted-foreground" aria-hidden />
                ) : (
                  <Sun className="size-4 text-muted-foreground" aria-hidden />
                )}
                <div>
                  <div className="text-[13px] font-medium">Dark theme</div>
                  <div className="text-[11px] text-muted-foreground">Terminal-style premium dark.</div>
                </div>
              </div>
              <Switch
                checked={themeIsDark}
                onCheckedChange={(checked) => {
                  const next = checked ? "dark" : "light";
                  setTheme(next);
                  void saveProfile({ themePreference: next });
                }}
                aria-label="Toggle dark theme"
              />
            </div>
          </CardContent>
        </Card>

        {/* Telegram */}
        <Card className="gap-0 lg:col-span-2">
          <CardHeader className="border-b border-border pb-4">
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <MessageSquareCode className="size-4 text-muted-foreground" aria-hidden />
              Telegram connection
            </CardTitle>
            <CardDescription>
              Telegram is a first-class control interface: create alerts, pause, stop and get
              repeated reminders — all through the bot.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[13px]">
                  Status:{" "}
                  {telegram?.linked ? (
                    <span className="font-medium text-success">linked</span>
                  ) : (
                    <span className="font-medium text-muted-foreground">not linked</span>
                  )}
                  {telegram?.linked && telegram.telegramUsername && (
                    <span className="text-muted-foreground"> · @{telegram.telegramUsername}</span>
                  )}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {telegram?.mode === "simulator" && (
                    <>Simulator mode — try the flow in the Bot Simulator page. </>
                  )}
                  {telegram?.linked && telegram.linkedAt
                    ? `linked ${formatDateTime(telegram.linkedAt)}`
                    : telegram?.mode === "api"
                      ? "generate a token and send /link TOKEN to the bot"
                      : ""}
                </div>
              </div>
              {telegram?.linked ? (
                <Button size="sm" variant="outline" onClick={() => void unlink()}>
                  <Link2Off className="size-3.5" aria-hidden />
                  Unlink
                </Button>
              ) : (
                <Button size="sm" onClick={() => void generateToken()} disabled={generating}>
                  {generating ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                  ) : (
                    <Link2 className="size-3.5" aria-hidden />
                  )}
                  Generate linking token
                </Button>
              )}
            </div>

            {linkToken && (
              <div className="rounded-lg border border-primary/25 bg-primary/5 p-4">
                <div className="text-[13px] font-medium">One-time token — use it once</div>
                <p className="mt-1 text-[12px] text-muted-foreground">
                  {telegram?.mode === "simulator"
                    ? "Copy this command and send it in the Bot Simulator:"
                    : "Send this command to the Telegram bot:"}{" "}
                  expires in{" "}
                  {formatDistanceToNowStrict(new Date(linkToken.expiresAt), { addSuffix: false })}.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <code className="flex-1 break-all rounded-md bg-background px-3 py-2 text-[12px]">
                    /link {linkToken.token}
                  </code>
                  <Button size="sm" variant="secondary" onClick={() => void copyToken()}>
                    {copied ? (
                      <>
                        <Check className="size-3.5" aria-hidden /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="size-3.5" aria-hidden /> Copy
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Session */}
        <Card className="gap-0 lg:col-span-2">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div>
              <div className="text-[13px] font-medium">Session</div>
              <div className="text-[11px] text-muted-foreground">
                Signed in as {user?.email}. Sessions expire after 30 days.
              </div>
            </div>
            <Button size="sm" variant="outline" onClick={() => void logout()}>
              Log out
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
