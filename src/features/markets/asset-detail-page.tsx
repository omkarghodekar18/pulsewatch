"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowLeft, Bell, LineChart as LineChartIcon } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { usePoll } from "@/hooks/use-poll";
import { api } from "@/lib/api";
import { POLL_INTERVALS } from "@/shared/constants";
import type { AssetWithQuoteDto, PricePoint } from "@/shared/types";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState } from "@/components/common/empty-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LinkButton } from "@/components/link-button";
import { Skeleton } from "@/components/ui/skeleton";
import { FreshnessBadge } from "@/components/price/freshness-badge";
import { formatPrice, timeAgo, providerLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

export function AssetDetailPage({ symbol }: { symbol: string }) {
  const { data: asset, loading } = usePoll<AssetWithQuoteDto>(
    () => api.get<AssetWithQuoteDto>(`/api/v1/assets/${symbol}/price`),
    POLL_INTERVALS.prices,
  );
  const { data: history } = usePoll<{ points: PricePoint[] }>(
    () => api.get<{ points: PricePoint[] }>(`/api/v1/assets/${symbol}/history?range=24h`),
    POLL_INTERVALS.prices,
  );

  const chartData = useMemo(() => {
    return (history?.points ?? []).map((point) => ({
      t: point.t,
      time: new Date(point.t).getTime(),
      value: Number(point.price), // display-only conversion
    }));
  }, [history]);

  const quote = asset?.quote;
  const change = quote?.changePercent ? Number(quote.changePercent) : null;

  if (loading && !asset) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-40" />
        <Skeleton className="h-80" />
      </div>
    );
  }

  if (!asset) {
    return (
      <EmptyState
        icon={<LineChartIcon className="size-5" aria-hidden />}
        title="Asset not found"
        description={`No asset with symbol ${symbol}.`}
        action={
          <LinkButton size="sm" variant="secondary" href="/markets">
            Back to markets
          </LinkButton>
        }
      />
    );
  }

  return (
    <div>
      <Link
        href="/markets"
        className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        Markets
      </Link>

      <PageHeader
        title={`${asset.symbol} · ${asset.name}`}
        description={`Live ${providerLabel(asset.provider, quote?.sourceLabel)} market data${quote?.sourceLabel === "SIMULATED" ? " — simulated dev feed, not real prices" : ""}`}
        action={
          <LinkButton size="sm" href={`/alerts?asset=${asset.symbol}`}>
            <Bell className="size-3.5" aria-hidden />
            Create alert
          </LinkButton>
        }
      />

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="gap-0 py-0 md:col-span-1">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Current price</span>
              {quote ? (
                <FreshnessBadge health={quote.health} isStale={quote.isStale} />
              ) : (
                <FreshnessBadge health="error" isStale={false} />
              )}
            </div>
            <div className="tnum mt-3 font-mono text-3xl font-semibold tracking-tight">
              {formatPrice(quote?.price ?? null, 2)}
            </div>
            <div className="mt-1.5 text-xs text-muted-foreground">USD</div>
            {change !== null ? (
              <div
                className={cn(
                  "tnum mt-3 text-[13px] font-medium",
                  change >= 0 ? "text-up" : "text-down",
                )}
              >
                {change >= 0 ? "+" : ""}
                {change.toFixed(2)}% over 24h
              </div>
            ) : (
              <div className="mt-3 text-[13px] text-muted-foreground">24h reference unavailable</div>
            )}
            <div className="mt-4 space-y-1.5 border-t border-border pt-4 text-[12px] text-muted-foreground">
              <div className="flex justify-between gap-2">
                <span>Provider</span>
                <span className="text-foreground">
                  {quote ? providerLabel(quote.provider, quote.sourceLabel) : asset.provider}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Provider time</span>
                <span>{quote ? timeAgo(quote.providerTimestamp) : "—"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Received</span>
                <span>{quote ? timeAgo(quote.receivedAt) : "—"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Pair</span>
                <span>
                  {asset.baseCurrency}/{asset.quoteCurrency}
                </span>
              </div>
              {quote?.lastError && (
                <div className="pt-1 text-warning">Note: {quote.lastError}</div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="gap-0 py-0 md:col-span-2">
          <CardHeader className="border-b border-border pb-4">
            <CardTitle className="text-sm font-medium">
              Price history — stored snapshots (last 24h)
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4">
            {chartData.length < 2 ? (
              <EmptyState
                className="border-0 py-16"
                icon={<LineChartIcon className="size-5" aria-hidden />}
                title="Not enough history yet"
                description="Snapshots are persisted by the market-data worker every minute. The chart fills in with real data — nothing is ever fabricated."
              />
            ) : (
              <div className="h-[320px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.28} />
                        <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      stroke="var(--border)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="time"
                      type="number"
                      scale="time"
                      domain={["dataMin", "dataMax"]}
                      tickFormatter={(t: number) =>
                        new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                      }
                      stroke="var(--muted-foreground)"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={48}
                    />
                    <YAxis
                      domain={["auto", "auto"]}
                      tickFormatter={(v: number) => v.toFixed(0)}
                      stroke="var(--muted-foreground)"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      width={56}
                    />
                    <Tooltip
                      cursor={{ stroke: "var(--border)" }}
                      contentStyle={{
                        background: "var(--popover)",
                        border: "1px solid var(--border)",
                        borderRadius: "var(--radius)",
                        fontSize: 12,
                      }}
                      labelFormatter={(label: React.ReactNode) =>
                        new Date(Number(label)).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      }
                      formatter={(value) =>
                        [formatPrice(String(value), 4), "Price"] as [string, string]
                      }
                    />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke="var(--chart-1)"
                      strokeWidth={1.8}
                      fill="url(#priceFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
