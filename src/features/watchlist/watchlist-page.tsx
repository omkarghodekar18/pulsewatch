"use client";

import { useState } from "react";
import Link from "next/link";
import { Bell, Plus, Star, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { usePoll } from "@/hooks/use-poll";
import { api, ApiClientError } from "@/lib/api";
import { POLL_INTERVALS } from "@/shared/constants";
import type { AssetWithQuoteDto } from "@/shared/types";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState } from "@/components/common/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/components/link-button";
import { Skeleton } from "@/components/ui/skeleton";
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
import { FreshnessBadge } from "@/components/price/freshness-badge";
import { formatPrice, timeAgo, providerLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

export function WatchlistPage() {
  const { data, loading, refresh } = usePoll<AssetWithQuoteDto[]>(
    () => api.get<AssetWithQuoteDto[]>("/api/v1/watchlist"),
    POLL_INTERVALS.prices,
  );
  const [removal, setRemoval] = useState<AssetWithQuoteDto | null>(null);
  const [removing, setRemoving] = useState(false);

  const removeAsset = async (asset: AssetWithQuoteDto, force: boolean) => {
    setRemoving(true);
    try {
      const result = await api.del<{ alertsKept: number }>(
        `/api/v1/watchlist/${asset.symbol}?force=${force}`,
      );
      toast.success(
        `${asset.symbol} removed${result.alertsKept > 0 ? ` — ${result.alertsKept} alert(s) kept active` : ""}`,
      );
      setRemoval(null);
      await refresh();
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Failed to remove");
    } finally {
      setRemoving(false);
    }
  };

  const assets = data ?? [];

  return (
    <div>
      <PageHeader
        title="Watchlist"
        description="Assets you follow. Removing an asset never deletes its alerts."
        action={
          <LinkButton size="sm" variant="secondary" href="/markets">
            <Plus className="size-3.5" aria-hidden />
            Add assets
          </LinkButton>
        }
      />

      {loading && !data ? (
        <div className="space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : assets.length === 0 ? (
        <EmptyState
          icon={<Star className="size-5" aria-hidden />}
          title="Your watchlist is empty"
          description="Add gold, bitcoin or ethereum from the Markets page to see live prices here."
          action={
            <LinkButton size="sm" href="/markets">
              Browse markets
            </LinkButton>
          }
        />
      ) : (
        <div className="space-y-3">
          {assets.map((asset) => {
            const quote = asset.quote;
            const change = quote?.changePercent ? Number(quote.changePercent) : null;
            return (
              <Card key={asset.id} className="gap-0 py-0">
                <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:gap-6 sm:p-5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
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
                    </div>
                    <div className="text-xs text-muted-foreground">{asset.name}</div>
                  </div>

                  <div className="flex items-center justify-between gap-6 sm:justify-end">
                    <div className="text-right">
                      <div className="tnum font-mono text-lg font-semibold">
                        {formatPrice(quote?.price ?? null, 2)}
                      </div>
                      {change !== null ? (
                        <div className={cn("tnum text-[11px]", change >= 0 ? "text-up" : "text-down")}>
                          {change >= 0 ? "+" : ""}
                          {change.toFixed(2)}%
                        </div>
                      ) : (
                        <div className="text-[11px] text-muted-foreground">n/a</div>
                      )}
                    </div>
                    <div className="hidden text-right text-[11px] text-muted-foreground lg:block">
                      <div>{quote ? providerLabel(quote.provider, quote.sourceLabel) : asset.provider}</div>
                      <div>{quote ? timeAgo(quote.receivedAt) : "waiting"}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <LinkButton size="sm" variant="secondary" href={`/alerts?asset=${asset.symbol}`}>
                      <Bell className="size-3.5" aria-hidden />
                      Alert
                    </LinkButton>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() => setRemoval(asset)}
                      aria-label={`Remove ${asset.symbol} from watchlist`}
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <AlertDialog open={removal !== null} onOpenChange={(open) => !open && setRemoval(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {removal && removal.activeAlertCount > 0 ? (
                <span className="flex items-center gap-2">
                  <TriangleAlert className="size-4 text-warning" aria-hidden />
                  {removal.activeAlertCount} active alert(s) on {removal.symbol}
                </span>
              ) : (
                `Remove ${removal?.symbol ?? ""} from watchlist?`
              )}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {removal && removal.activeAlertCount > 0
                ? "Your alerts for this asset will NOT be deleted. They keep monitoring and reminding until they expire. Remove anyway?"
                : "You can add it back anytime from the Markets page."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={removing}
              onClick={() => removal && void removeAsset(removal, true)}
            >
              {removing ? "Removing…" : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
