import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { LiveIcon } from "./live-icon";

/**
 * Feed status chip. Distinct states:
 *  - Live: MT5 feed healthy and fresh
 *  - Stale: last quote is beyond the freshness budget (ageing out)
 *  - Disconnected: the MT5 gateway is unreachable/errored — the price shown
 *    alongside is the last known one and is NOT live
 *  - No data: the instrument has never received a quote
 */
export function FreshnessBadge({
  health,
  isStale,
  className,
}: {
  health: "ok" | "stale" | "error" | "none";
  isStale: boolean;
  className?: string;
}) {
  if (health === "ok" && !isStale) {
    return (
      <Badge variant="outline" className={cn("gap-1.5 border-success/25 text-success", className)}>
        <LiveIcon className="size-1.5" />
        Live
      </Badge>
    );
  }
  if (health === "error") {
    return (
      <Badge variant="outline" className={cn("gap-1 border-destructive/25 text-destructive", className)}>
        Disconnected
      </Badge>
    );
  }
  if (health === "stale" || isStale) {
    return (
      <Badge variant="outline" className={cn("gap-1.5 border-warning/25 text-warning", className)}>
        Stale
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className={cn("gap-1.5 text-muted-foreground", className)}>
      No data
    </Badge>
  );
}
