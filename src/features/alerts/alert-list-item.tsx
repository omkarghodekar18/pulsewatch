"use client";

import Link from "next/link";
import { formatDistanceToNowStrict } from "date-fns";
import { ArrowRight, Bell, MoreHorizontal, Pause, Play, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AlertStatusBadge } from "@/components/alerts/alert-status-badge";
import { LinkButton } from "@/components/link-button";
import { api, ApiClientError } from "@/lib/api";
import { conditionLabel, formatPrice, shortId } from "@/lib/format";
import type { AlertDto } from "@/shared/types";
import { useState } from "react";

function expiryLabel(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "expired";
  return `in ${formatDistanceToNowStrict(new Date(iso))}`;
}

export function AlertListItem({
  alert,
  onChanged,
}: {
  alert: AlertDto;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const act = async (action: "pause" | "resume" | "stop") => {
    setBusy(true);
    try {
      await api.patch(`/api/v1/alerts/${alert.id}/${action}`);
      toast.success(
        action === "pause"
          ? "Alert paused — reminders and monitoring on hold"
          : action === "resume"
            ? "Alert resumed"
            : "Alert stopped — reminders ended permanently",
      );
      onChanged();
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Action failed");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api.del(`/api/v1/alerts/${alert.id}`);
      toast.success("Alert deleted");
      onChanged();
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Delete failed");
    } finally {
      setBusy(false);
      setConfirmDelete(false);
    }
  };

  const canPause = alert.status === "ACTIVE" || alert.status === "TRIGGERED";
  const canResume = alert.status === "PAUSED";
  const canStop = ["ACTIVE", "TRIGGERED", "PAUSED"].includes(alert.status);

  return (
    <div className="flex items-center gap-3 px-4 py-4 sm:px-5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/alerts/${alert.id}`}
            className="text-[14px] font-semibold tracking-tight hover:underline"
          >
            {alert.asset.symbol}
          </Link>
          <span className="text-[13px] text-muted-foreground">
            {conditionLabel(alert.condition)}{" "}
            <span className="tnum font-mono text-foreground">{formatPrice(alert.targetPrice)}</span>
          </span>
          <AlertStatusBadge status={alert.status} />
          <span className="hidden text-[11px] text-muted-foreground sm:inline">
            {shortId(alert.id)}
          </span>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted-foreground">
          <span>
            {alert.status === "EXPIRED" ? "expired" : `expires ${expiryLabel(alert.expiryAt)}`}
          </span>
          <span aria-hidden>·</span>
          <span>reminders every {Math.round(alert.repeatIntervalSeconds / 60)}m</span>
          {alert.triggeredAt && (
            <>
              <span aria-hidden>·</span>
              <span>
                triggered at <span className="tnum">{formatPrice(alert.triggerPrice, 2)}</span>
              </span>
            </>
          )}
          {alert.status === "TRIGGERED" && alert.lastNotificationAt && (
            <>
              <span aria-hidden>·</span>
              <span>last reminder {expiryLabel(alert.lastNotificationAt).replace("in ", "")} ago</span>
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1">
        {canPause && (
          <Button
            size="icon"
            variant="ghost"
            className="size-8 text-muted-foreground hover:text-foreground"
            onClick={() => void act("pause")}
            disabled={busy}
            title="Pause"
            aria-label={`Pause alert ${shortId(alert.id)}`}
          >
            <Pause className="size-3.5" aria-hidden />
          </Button>
        )}
        {canResume && (
          <Button
            size="icon"
            variant="ghost"
            className="size-8 text-muted-foreground hover:text-foreground"
            onClick={() => void act("resume")}
            disabled={busy}
            title="Resume"
            aria-label={`Resume alert ${shortId(alert.id)}`}
          >
            <Play className="size-3.5" aria-hidden />
          </Button>
        )}
        {canStop && (
          <Button
            size="icon"
            variant="ghost"
            className="size-8 text-muted-foreground hover:text-foreground"
            onClick={() => void act("stop")}
            disabled={busy}
            title="Stop permanently"
            aria-label={`Stop alert ${shortId(alert.id)}`}
          >
            <Square className="size-3.5" aria-hidden />
          </Button>
        )}
        <LinkButton size="icon" variant="ghost" className="size-8 text-muted-foreground hover:text-foreground" href={`/alerts/${alert.id}`} aria-label="View details">
          <ArrowRight className="size-3.5" aria-hidden />
        </LinkButton>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                size="icon"
                variant="ghost"
                className="size-8 text-muted-foreground hover:text-foreground"
                aria-label="More actions"
              />
            }
          >
            <MoreHorizontal className="size-4" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Actions</DropdownMenuLabel>
            {canPause && (
              <DropdownMenuItem onClick={() => void act("pause")}>
                <Pause className="size-3.5" aria-hidden /> Pause
              </DropdownMenuItem>
            )}
            {canResume && (
              <DropdownMenuItem onClick={() => void act("resume")}>
                <Play className="size-3.5" aria-hidden /> Resume
              </DropdownMenuItem>
            )}
            {canStop && (
              <DropdownMenuItem onClick={() => void act("stop")} className="text-destructive focus:text-destructive">
                <Square className="size-3.5" aria-hidden /> Stop permanently
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => setConfirmDelete(true)}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="size-3.5" aria-hidden /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this alert?</AlertDialogTitle>
            <AlertDialogDescription>
              {alert.asset.symbol} {conditionLabel(alert.condition)} {formatPrice(alert.targetPrice)}.
              This removes the alert and its history. Stopping instead keeps the record.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void remove()}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function AlertListSkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="divide-y divide-border">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex items-center gap-3 px-5 py-4">
          <div className="h-4 w-24 animate-pulse rounded bg-muted" />
          <div className="h-3 w-32 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}

export const AlertItemIcon = Bell;
