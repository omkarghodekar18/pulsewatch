import { cn } from "@/lib/utils";

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-border px-6 py-14 text-center",
        className,
      )}
    >
      {icon && (
        <span className="mb-4 flex size-11 items-center justify-center rounded-full bg-secondary text-muted-foreground">
          {icon}
        </span>
      )}
      <h3 className="text-[15px] font-medium">{title}</h3>
      {description && (
        <p className="mt-1.5 max-w-sm text-[13px] text-muted-foreground">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
