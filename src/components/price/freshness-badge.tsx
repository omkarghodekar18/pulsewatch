import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { LiveIcon } from "./live-icon";

export function FreshnessBadge({
  health,
  isStale,
  className,
}: {
  health: "ok" | "stale" | "error";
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
