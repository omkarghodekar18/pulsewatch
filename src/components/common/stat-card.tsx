import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "default",
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: React.ReactNode;
  tone?: "default" | "accent" | "warning";
}) {
  return (
    <Card className="gap-0 py-0">
      <CardContent className="flex items-start justify-between p-5">
        <div>
          <div className="text-xs font-medium text-muted-foreground">{label}</div>
          <div className="tnum mt-2 font-mono text-2xl font-semibold tracking-tight">{value}</div>
          {hint && <div className="mt-1 text-[11px] text-muted-foreground">{hint}</div>}
        </div>
        {icon && (
          <span
            className={cn(
              "flex size-9 items-center justify-center rounded-lg",
              tone === "accent" && "bg-primary/10 text-primary",
              tone === "warning" && "bg-warning/10 text-warning",
              tone === "default" && "bg-secondary text-secondary-foreground",
            )}
          >
            {icon}
          </span>
        )}
      </CardContent>
    </Card>
  );
}
