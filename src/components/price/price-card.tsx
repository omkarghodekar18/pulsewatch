import Link from "next/link";
import { ArrowUpRight, ArrowDownRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { FreshnessBadge } from "./freshness-badge";
import { formatPrice, timeAgo, providerLabel } from "@/lib/format";
import type { AssetWithQuoteDto } from "@/shared/types";
import { cn } from "@/lib/utils";

/**
 * Market-wide price card: symbol, name, exact price, 24h % change (only when a
 * reliable reference snapshot exists), provider, freshness, last update.
 */
export function PriceCard({
  asset,
  href = `/markets/${asset.symbol}`,
  footer,
}: {
  asset: AssetWithQuoteDto;
  href?: string;
  footer?: React.ReactNode;
}) {
  const quote = asset.quote;
  const change = quote?.changePercent ? Number(quote.changePercent) : null;
  const changeUp = change !== null && change >= 0;

  return (
    <Link href={href} className="group block focus-visible:outline-none">
      <Card className="h-full gap-0 py-0 transition-colors group-hover:border-primary/30 group-focus-visible:border-primary">
        <CardContent className="flex h-full flex-col p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[15px] font-semibold tracking-tight">{asset.symbol}</div>
              <div className="text-xs text-muted-foreground">{asset.name}</div>
            </div>
            {quote ? (
              <FreshnessBadge health={quote.health} isStale={quote.isStale} />
            ) : (
              <FreshnessBadge health="error" isStale={false} />
            )}
          </div>

          <div className="mt-4 flex items-baseline gap-2">
            <span className="tnum font-mono text-2xl font-semibold tracking-tight">
              {formatPrice(quote?.price ?? null, 2)}
            </span>
            <span className="text-xs text-muted-foreground">USD</span>
          </div>

          <div className="mt-1.5 flex items-center gap-2 text-xs">
            {change !== null ? (
              <span className={cn("tnum flex items-center gap-0.5", changeUp ? "text-up" : "text-down")}>
                {changeUp ? (
                  <ArrowUpRight className="size-3.5" aria-hidden />
                ) : (
                  <ArrowDownRight className="size-3.5" aria-hidden />
                )}
                {Math.abs(change).toFixed(2)}%
              </span>
            ) : (
              <span className="text-muted-foreground">24h change n/a</span>
            )}
          </div>

          <div className="mt-auto pt-4 text-[11px] text-muted-foreground">
            <div className="flex items-center justify-between gap-2">
              <span>{quote ? providerLabel(quote.provider, quote.sourceLabel) : asset.provider}</span>
              <span>{quote ? `updated ${timeAgo(quote.receivedAt)}` : "waiting for data"}</span>
            </div>
            {footer}
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
