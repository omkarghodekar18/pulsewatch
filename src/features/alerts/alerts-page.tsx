"use client";

import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Bell, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { usePoll } from "@/hooks/use-poll";
import { api } from "@/lib/api";
import { POLL_INTERVALS, ALERT_STATUSES } from "@/shared/constants";
import type { AlertDto, AlertListDto, AssetWithQuoteDto } from "@/shared/types";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState } from "@/components/common/empty-state";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AlertForm } from "./alert-form";
import { AlertListItem } from "./alert-list-item";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 10;

function AlertsContent() {
  const searchParams = useSearchParams();
  const assetParam = searchParams.get("asset");

  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [assetFilter, setAssetFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [nonce, setNonce] = useState(0);

  // Changing any filter resets to the first page.
  const applyStatusFilter = (value: string) => {
    setStatusFilter(value);
    setPage(1);
  };
  const applyAssetFilter = (value: string) => {
    setAssetFilter(value);
    setPage(1);
  };
  const applyQuery = (value: string) => {
    setQuery(value);
    setPage(1);
  };

  const { data: assets } = usePoll<AssetWithQuoteDto[]>(
    () => api.get<AssetWithQuoteDto[]>("/api/v1/assets"),
    POLL_INTERVALS.prices,
  );

  const alertsQuery = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (assetFilter !== "all") params.set("asset", assetFilter);
    if (query.trim()) params.set("q", query.trim());
    return params.toString();
  }, [statusFilter, assetFilter, query, page]);

  const { data: alerts, loading, refresh } = usePoll<AlertListDto>(
    () => api.get<AlertListDto>(`/api/v1/alerts?${alertsQuery}`),
    POLL_INTERVALS.dashboard,
  );

  const handleChanged = () => {
    void refresh();
    setNonce((n) => n + 1); // re-render the form (prefilled list may change)
  };

  const items = alerts?.items ?? [];
  const total = alerts?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <PageHeader
        title="Alerts"
        description="Every alert has a mandatory expiry. Reminders repeat until you pause or stop them."
      />

      <div className="space-y-5">
        <AlertForm
          key={nonce}
          assets={assets ?? []}
          defaultAsset={assetParam}
          onCreated={handleChanged}
        />

        {/* Filters */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-56">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              value={query}
              onChange={(event) => applyQuery(event.target.value)}
              placeholder="Search by asset…"
              className="pl-9"
              aria-label="Search alerts"
            />
          </div>
          <div className="flex gap-2">
            <Select value={statusFilter} onValueChange={(value) => value !== null && applyStatusFilter(value)}>
              <SelectTrigger className="w-36" aria-label="Filter by status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {ALERT_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {status.charAt(0) + status.slice(1).toLowerCase()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={assetFilter} onValueChange={(value) => value !== null && applyAssetFilter(value)}>
              <SelectTrigger className="w-36" aria-label="Filter by asset">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All assets</SelectItem>
                {(assets ?? []).map((asset) => (
                  <SelectItem key={asset.symbol} value={asset.symbol}>
                    {asset.symbol}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* List */}
        <Card className="gap-0 overflow-hidden py-0">
          {loading && !alerts ? (
            <div className="divide-y divide-border">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="flex items-center gap-3 px-5 py-4">
                  <div className="h-4 w-24 animate-pulse rounded bg-muted" />
                  <div className="h-3 w-40 animate-pulse rounded bg-muted" />
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              className="border-0"
              icon={<Bell className="size-5" aria-hidden />}
              title="No alerts found"
              description={
                total === 0
                  ? "Create your first alert with the form above — or from Telegram."
                  : "Try changing the filters."
              }
            />
          ) : (
            <>
              <div className="divide-y divide-border">
                {items.map((alert: AlertDto) => (
                  <AlertListItem key={alert.id} alert={alert} onChanged={handleChanged} />
                ))}
              </div>
              {totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-border px-5 py-3">
                  <span className="text-[12px] text-muted-foreground">
                    Page {page} of {totalPages} · {total} alert{total === 1 ? "" : "s"}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      size="icon"
                      variant="outline"
                      className={cn("size-8", page === 1 && "pointer-events-none opacity-40")}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      aria-label="Previous page"
                    >
                      <ChevronLeft className="size-4" aria-hidden />
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      className={cn("size-8", page >= totalPages && "pointer-events-none opacity-40")}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      aria-label="Next page"
                    >
                      <ChevronRight className="size-4" aria-hidden />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

export function AlertsPage() {
  return (
    <Suspense>
      <AlertsContent />
    </Suspense>
  );
}
