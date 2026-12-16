"use client";

import Link from "next/link";
import { formatDistanceToNowStrict } from "date-fns";
import {
  ArrowLeft,
  Bell,
  CheckCircle2,
  CircleSlash,
  History,
  Pause,
  Play,
  Square,
  Timer,
  XCircle,
} from "lucide-react";
import { usePoll } from "@/hooks/use-poll";
import { api } from "@/lib/api";
import { POLL_INTERVALS } from "@/shared/constants";
import type { AlertDetailDto } from "@/shared/types";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState } from "@/components/common/empty-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LinkButton } from "@/components/link-button";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { AlertStatusBadge } from "@/components/alerts/alert-status-badge";
import { conditionLabel, formatDateTime, formatPrice, shortId, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

const EVENT_ICONS: Record<string, React.ReactNode> = {
  CREATED: <Bell className="size-3.5" aria-hidden />,
  TRIGGERED: <CheckCircle2 className="size-3.5" aria-hidden />,
  PAUSED: <Pause className="size-3.5" aria-hidden />,
  RESUMED: <Play className="size-3.5" aria-hidden />,
  STOPPED: <Square className="size-3.5" aria-hidden />,
  EXPIRED: <Timer className="size-3.5" aria-hidden />,
  NOTIFICATION_SENT: <CheckCircle2 className="size-3.5" aria-hidden />,
  NOTIFICATION_FAILED: <XCircle className="size-3.5" aria-hidden />,
  DELETED: <CircleSlash className="size-3.5" aria-hidden />,
};

export function AlertDetailPage({ alertId }: { alertId: string }) {
  const { data: alert, loading } = usePoll<AlertDetailDto>(
    () => api.get<AlertDetailDto>(`/api/v1/alerts/${alertId}`),
    POLL_INTERVALS.dashboard,
  );

  if (loading && !alert) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (!alert) {
    return (
      <EmptyState
        icon={<Bell className="size-5" aria-hidden />}
        title="Alert not found"
        description="It may have been deleted."
        action={
          <LinkButton size="sm" variant="secondary" href="/alerts">
            Back to alerts
          </LinkButton>
        }
      />
    );
  }

  return (
    <div>
      <Link
        href="/alerts"
        className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        Alerts
      </Link>

      <PageHeader
        title={`${alert.asset.symbol} ${conditionLabel(alert.condition)} ${formatPrice(alert.targetPrice)}`}
        description={`Alert ${shortId(alert.id)} · created ${timeAgo(alert.createdAt)} via ${alert.createdVia}`}
        action={<AlertStatusBadge status={alert.status} />}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="gap-0 lg:col-span-1">
          <CardHeader className="border-b border-border pb-4">
            <CardTitle className="text-sm font-medium">Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 p-5 text-[13px]">
            <Row label="Asset" value={`${alert.asset.name} (${alert.asset.symbol})`} />
            <Row label="Condition" value={conditionLabel(alert.condition)} />
            <Row
              label="Target price"
              value={<span className="tnum font-mono">{formatPrice(alert.targetPrice)}</span>}
            />
            <Row
              label="Expiry"
              value={
                alert.status === "EXPIRED"
                  ? formatDateTime(alert.expiryAt)
                  : `${formatDateTime(alert.expiryAt)} (${formatDistanceToNowStrict(new Date(alert.expiryAt))} left)`
              }
            />
            <Row label="Reminder interval" value={`every ${Math.round(alert.repeatIntervalSeconds / 60)} min`} />
            {alert.triggeredAt && (
              <>
                <Separator />
                <Row label="Triggered" value={formatDateTime(alert.triggeredAt)} />
                <Row
                  label="Trigger price"
                  value={<span className="tnum font-mono">{formatPrice(alert.triggerPrice, 2)}</span>}
                />
                <Row
                  label="Last reminder"
                  value={alert.lastNotificationAt ? timeAgo(alert.lastNotificationAt) : "—"}
                />
              </>
            )}
            <Separator />
            <Row label="Created" value={formatDateTime(alert.createdAt)} />
            <Row label="Updated" value={timeAgo(alert.updatedAt)} />
          </CardContent>
        </Card>

        <Card className="gap-0 lg:col-span-2">
          <CardHeader className="border-b border-border pb-4">
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <History className="size-4 text-muted-foreground" aria-hidden />
              Event history
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {alert.events.length === 0 ? (
              <EmptyState className="border-0 py-10" title="No recorded events" />
            ) : (
              <ol className="divide-y divide-border">
                {alert.events.map((event) => (
                  <li key={event.id} className="flex items-start gap-3 px-5 py-3.5">
                    <span
                      className={cn(
                        "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground",
                        event.eventType === "TRIGGERED" && "bg-primary/10 text-primary",
                        event.eventType === "NOTIFICATION_FAILED" && "bg-destructive/10 text-destructive",
                      )}
                    >
                      {EVENT_ICONS[event.eventType] ?? <CircleSlash className="size-3.5" aria-hidden />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-[13px] font-medium capitalize">
                          {event.eventType.replace(/_/g, " ").toLowerCase()}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {formatDateTime(event.createdAt)}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[12px] text-muted-foreground">
                        {summarizeEvent(event.eventType, event.eventData)}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right">{value}</span>
    </div>
  );
}

function summarizeEvent(type: string, data: Record<string, unknown>): string {
  switch (type) {
    case "CREATED":
      return "alert created and active";
    case "TRIGGERED":
      return `price hit ${String(data.triggerPrice ?? "")}`;
    case "NOTIFICATION_SENT":
      return data.afterFailures && Number(data.afterFailures) > 0
        ? `telegram delivered after ${data.afterFailures} failed attempt(s)`
        : `telegram reminder delivered (${String(data.kind ?? "reminder").toLowerCase()})`;
    case "NOTIFICATION_FAILED":
      return `delivery failed: ${String(data.error ?? "unknown error")}`;
    case "PAUSED":
      return `reminders and monitoring paused (from ${String(data.from ?? "").toLowerCase()})`;
    case "RESUMED":
      return `restored to ${String(data.to ?? "").toLowerCase()}`;
    case "STOPPED":
      return "reminders ended permanently";
    case "EXPIRED":
      return "mandatory expiry reached — monitoring stopped";
    default:
      return "";
  }
}
