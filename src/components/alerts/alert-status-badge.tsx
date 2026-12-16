import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { ALERT_STATUS_META, type AlertStatusT } from "@/shared/constants";

const TONE_CLASSES: Record<
  "success" | "warning" | "muted" | "danger" | "accent",
  string
> = {
  success: "border-success/25 text-success",
  warning: "border-warning/30 text-warning",
  muted: "border-border text-muted-foreground",
  danger: "border-destructive/25 text-destructive",
  accent: "border-primary/30 text-primary",
};

export function AlertStatusBadge({
  status,
  className,
}: {
  status: AlertStatusT;
  className?: string;
}) {
  const meta = ALERT_STATUS_META[status];
  return (
    <Badge variant="outline" className={cn("text-[11px]", TONE_CLASSES[meta.tone], className)}>
      {meta.label}
    </Badge>
  );
}
