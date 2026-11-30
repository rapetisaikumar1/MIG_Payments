import Link from "next/link";
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { cn } from "cn";

export type StatTone = "default" | "success" | "warning" | "danger" | "info" | "violet";

const iconTone: Record<StatTone, string> = {
  default: "bg-muted text-muted-foreground",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  info: "bg-info-soft text-info",
  violet: "bg-violet-soft text-violet",
};

const valueTone: Record<StatTone, string> = {
  default: "text-foreground",
  success: "text-foreground",
  warning: "text-warning",
  danger: "text-danger",
  info: "text-foreground",
  violet: "text-foreground",
};

/**
 * KPI tile. `value` can be a string or a node (e.g. <Money/>).
 * `tone` tints the icon chip; "danger"/"warning" also colour the value.
 * `trend` renders a small up/down delta next to the hint; `good` decides its colour.
 * `href` makes the whole card a link.
 */
export function StatCard({
  label,
  value,
  hint,
  tone = "default",
  icon: Icon,
  trend,
  href,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: StatTone;
  icon?: React.ComponentType<{ className?: string }>;
  trend?: { value: string; direction: "up" | "down" | "flat"; good?: boolean };
  href?: string;
  className?: string;
}) {
  const TrendIcon = trend?.direction === "up" ? ArrowUpRight : trend?.direction === "down" ? ArrowDownRight : ArrowRight;
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-muted-foreground">{label}</p>
        {Icon ? (
          <span className={cn("-mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md", iconTone[tone])}>
            <Icon className="size-4" />
          </span>
        ) : null}
      </div>
      <p className={cn("mt-1.5 tabular text-2xl leading-tight font-semibold tracking-[-0.02em]", valueTone[tone])}>{value}</p>
      {hint || trend ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {trend ? (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 font-medium",
                trend.good === undefined ? "text-muted-foreground" : trend.good ? "text-success" : "text-danger",
              )}
            >
              <TrendIcon className="size-3.5" />
              {trend.value}
            </span>
          ) : null}
          {hint ? <span className="min-w-0">{hint}</span> : null}
        </div>
      ) : null}
    </>
  );
  const classes = cn("block rounded-lg border border-border bg-card p-4 shadow-xs", className);
  if (href) {
    return (
      <Link
        href={href}
        className={cn(classes, "transition-colors outline-none hover:border-input hover:bg-muted/30 focus-visible:ring-3 focus-visible:ring-ring/25")}
      >
        {body}
      </Link>
    );
  }
  return <article className={classes}>{body}</article>;
}

/** Responsive grid for a row of StatCards (1 → 2 → 4 columns). */
export function StatGrid({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("grid gap-3 sm:grid-cols-2 xl:grid-cols-4", className)}>{children}</div>;
}
