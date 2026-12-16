"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Search, Star, ArrowRight, Bell } from "lucide-react";
import { toast } from "sonner";
import { usePoll } from "@/hooks/use-poll";
import { api, ApiClientError } from "@/lib/api";
import { POLL_INTERVALS } from "@/shared/constants";
import type { AssetWithQuoteDto } from "@/shared/types";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState } from "@/components/common/empty-state";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/components/link-button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { FreshnessBadge } from "@/components/price/freshness-badge";
import { formatPrice, timeAgo, providerLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

export function MarketsPage() {
  const { data, loading, refresh } = usePoll<AssetWithQuoteDto[]>(
    () => api.get<AssetWithQuoteDto[]>("/api/v1/assets"),
    POLL_INTERVALS.prices,
  );
  const [query, setQuery] = useState("");
  const [busySymbol, setBusySymbol] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const items = data ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (asset) =>
        asset.symbol.toLowerCase().includes(q) ||
        asset.name.toLowerCase().includes(q),
    );
  }, [data, query]);

  const toggleWatchlist = async (asset: AssetWithQuoteDto) => {
    setBusySymbol(asset.symbol);
    try {
      if (asset.inWatchlist) {
        // Removing from Markets page is only allowed without live alerts to
        // keep the flow simple; the Watchlist page handles the warning flow.
        const result = await api
          .del<{ removed?: boolean }>(`/api/v1/watchlist/${asset.symbol}`)
          .catch(async (error) => {
            if (error instanceof ApiClientError && error.status === 409) {
              toast.error("This asset still has active alerts. Remove it from the Watchlist page.");
            }
            throw error;
          });
        if (result) toast.success(`${asset.symbol} removed from watchlist`);
      } else {
        await api.post("/api/v1/watchlist", { symbol: asset.symbol });
        toast.success(`${asset.symbol} added to watchlist`);
      }
      await refresh();
    } catch (error) {
      if (!(error instanceof ApiClientError && error.status === 409)) {
        toast.error("Action failed. Try again.");
      }
    } finally {
      setBusySymbol(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Markets"
        description="Supported assets with live provider data. One global feed serves every user."
      />

      <div className="relative mb-5 max-w-sm">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search assets…"
          className="pl-9"
          aria-label="Search assets"
        />
      </div>

      {loading && !data ? (
        <div className="space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Search className="size-5" aria-hidden />}
          title={query ? `No assets match "${query}"` : "No assets available"}
          description={query ? "Try a different search." : undefined}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((asset) => {
            const quote = asset.quote;
            const change = quote?.changePercent ? Number(quote.changePercent) : null;
            return (
              <Card key={asset.id} className="gap-0 py-0 transition-colors hover:border-primary/25">
                <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:gap-6 sm:p-5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5">
                      <Link
                        href={`/markets/${asset.symbol}`}
                        className="text-[15px] font-semibold tracking-tight hover:underline"
                      >
                        {asset.symbol}
                      </Link>
                      {quote ? (
                        <FreshnessBadge health={quote.health} isStale={quote.isStale} />
                      ) : (
                        <FreshnessBadge health="error" isStale={false} />
                      )}
                      {asset.activeAlertCount > 0 && (
                        <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                          <Bell className="size-3" aria-hidden />
                          {asset.activeAlertCount}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">{asset.name}</div>
                  </div>

                  <div className="flex items-center justify-between gap-6 sm:justify-end">
                    <div className="text-right">
                      <div className="tnum font-mono text-lg font-semibold">
                        {formatPrice(quote?.price ?? null, 2)}
                      </div>
                      {change !== null ? (
                        <div
                          className={cn(
                            "tnum text-[11px]",
                            change >= 0 ? "text-up" : "text-down",
                          )}
                        >
                          {change >= 0 ? "+" : ""}
                          {change.toFixed(2)}% 24h
                        </div>
                      ) : (
                        <div className="text-[11px] text-muted-foreground">24h n/a</div>
                      )}
                    </div>

                    <div className="hidden text-right text-[11px] text-muted-foreground lg:block">
                      <div>{quote ? providerLabel(quote.provider, quote.sourceLabel) : asset.provider}</div>
                      <div>{quote ? timeAgo(quote.receivedAt) : "waiting"}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant={asset.inWatchlist ? "secondary" : "default"}
                      disabled={busySymbol === asset.symbol}
                      onClick={() => void toggleWatchlist(asset)}
                    >
                      {asset.inWatchlist ? (
                        <>
                          <Star className="size-3.5 fill-current" aria-hidden /> Watching
                        </>
                      ) : (
                        <>
                          <Plus className="size-3.5" aria-hidden /> Watch
                        </>
                      )}
                    </Button>
                    <LinkButton size="sm" variant="ghost" href={`/markets/${asset.symbol}`}>
                      Details
                      <ArrowRight className="size-3.5" aria-hidden />
                    </LinkButton>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
