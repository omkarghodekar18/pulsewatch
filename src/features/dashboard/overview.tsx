"use client";

import Link from "next/link";
import { Bell, MessageSquareCode, MessageSquareOff, Radio } from "lucide-react";
import { usePoll } from "@/hooks/use-poll";
import { api } from "@/lib/api";
import { POLL_INTERVALS } from "@/shared/constants";
import type { DashboardOverviewDto } from "@/shared/types";
import { PageHeader } from "@/components/common/page-header";
import { StatCard } from "@/components/common/stat-card";
import { EmptyState } from "@/components/common/empty-state";
import { PriceCard } from "@/components/price/price-card";
import { LinkButton } from "@/components/link-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

export function Overview() {
  const { data, loading } = usePoll<DashboardOverviewDto>(
    () => api.get<DashboardOverviewDto>("/api/v1/dashboard/overview"),
    POLL_INTERVALS.dashboard,
  );

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-48" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
        <Skeleton className="h-56" />
      </div>
    );
  }

  const providerDown = data.providers.filter((provider) => provider.health !== "ok");

  return (
    <div className="space-y-7">
      <PageHeader
        title="Overview"
        description="Market prices, your alert activity and system health."
      />

      {/* Prices */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[13px] font-medium text-muted-foreground">Markets</h2>
          <Link href="/markets" className="text-xs text-muted-foreground hover:text-foreground">
            View all →
          </Link>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.assets.map((asset) => (
            <PriceCard key={asset.id} asset={asset} href={`/markets/${asset.symbol}`} />
          ))}
        </div>
      </section>

      {/* Stats */}
      <section className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Active alerts"
          value={data.counts.activeAlerts}
          hint="waiting for target price"
          tone="accent"
          icon={<Bell className="size-4" aria-hidden />}
        />
        <StatCard
          label="Triggered"
          value={data.counts.triggeredAlerts}
          hint="reminders running"
          tone="warning"
          icon={<Radio className="size-4" aria-hidden />}
        />
        <StatCard
          label="Telegram"
          value={data.telegram.linked ? "Linked" : "Not linked"}
          hint={
            data.telegram.mode === "simulator"
              ? "simulator mode — link in Settings"
              : data.telegram.linked
                ? "notifications enabled"
                : "link to receive notifications"
          }
          icon={
            data.telegram.linked ? (
              <MessageSquareCode className="size-4" aria-hidden />
            ) : (
              <MessageSquareOff className="size-4" aria-hidden />
            )
          }
        />
      </section>

      {/* Activity + health */}
      <section className="grid gap-4 lg:grid-cols-2">
        <Card className="gap-0">
          <CardHeader className="border-b border-border pb-4">
            <CardTitle className="text-sm font-medium">Recent alert activity</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {data.recentEvents.length === 0 ? (
              <EmptyState
                className="border-0 py-10"
                icon={<Bell className="size-5" aria-hidden />}
                title="No activity yet"
                description="Create your first alert and activity will show up here."
                action={
                  <LinkButton size="sm" variant="secondary" href="/alerts">
                    Create an alert
                  </LinkButton>
                }
              />
            ) : (
              <ul className="divide-y divide-border">
                {data.recentEvents.map((event) => (
                  <li key={event.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                    <div className="min-w-0">
                      <div className="text-[13px]">
                        {event.alert ? (
                          <Link
                            href={`/alerts/${event.alert.id}`}
                            className="font-medium hover:underline"
                          >
                            {event.alert.symbol}{" "}
                            <span className="text-muted-foreground">
                              {event.alert.condition === "ABOVE" ? "above" : "below"}
                            </span>{" "}
                            {event.alert.targetPrice}
                          </Link>
                        ) : (
                          "Alert"
                        )}
                      </div>
                      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                        {event.eventType.replace(/_/g, " ").toLowerCase()}
                      </div>
                    </div>
                    <span className="whitespace-nowrap text-[11px] text-muted-foreground">
                      {timeAgo(event.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="gap-0">
          <CardHeader className="border-b border-border pb-4">
            <CardTitle className="text-sm font-medium">System health</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 p-5">
            <div className="space-y-2.5">
              {data.providers.map((provider) => (
                <div key={provider.provider} className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-[13px]">
                    <span
                      className={cn(
                        "size-2 rounded-full",
                        provider.health === "ok" && "bg-success",
                        provider.health === "stale" && "bg-warning",
                        provider.health === "error" && "bg-destructive",
                      )}
                      aria-hidden
                    />
                    <span className="font-medium">{provider.provider}</span>
                    <span className="text-muted-foreground">{provider.symbols.join(", ")}</span>
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    {provider.lastReceivedAt ? timeAgo(provider.lastReceivedAt) : "no data"}
                  </span>
                </div>
              ))}
            </div>

            <div className="border-t border-border pt-4">
              <div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Workers
              </div>
              <div className="grid gap-2">
                {data.workers.map((worker) => (
                  <div key={worker.name} className="flex items-center justify-between gap-2">
                    <span className="text-[13px]">{worker.name}</span>
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[11px]",
                        worker.status === "ok"
                          ? "border-success/25 text-success"
                          : "border-destructive/25 text-destructive",
                      )}
                    >
                      {worker.status}
                    </Badge>
                  </div>
                ))}
                {data.workers.length === 0 && (
                  <p className="text-[13px] text-muted-foreground">
                    Workers have not reported yet.
                  </p>
                )}
              </div>
            </div>

            {providerDown.length > 0 && (
              <p className="rounded-lg bg-warning/10 px-3 py-2 text-[12px] text-warning">
                The MT5 Gateway feed is currently unavailable. Prices are not
                being updated and alerts are paused until the feed returns — no
                alert is ever evaluated against a stale price.
              </p>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
