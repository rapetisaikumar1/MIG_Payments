import { Children } from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { cn } from "cn";

export type StatTone = "default" | "success" | "warning" | "danger" | "info" | "violet";

// Only states that need attention colour the number. Everything else stays ink.
const valueTone: Record<StatTone, string> = {
  default: "text-foreground",
  success: "text-foreground",
  warning: "text-warning",
  danger: "text-danger",
  info: "text-foreground",
  violet: "text-foreground",
};

/**
 * One cell of a summary strip. Always render inside <StatGrid>.
 *   label  12px muted
 *   value  20px semibold tabular (string or node, e.g. <Money/>)
 *   hint   12px muted meta line
 * `tone`: "danger"/"warning" colour the value (use only when the number is non-zero);
 *   other tones are accepted for compatibility and render neutral.
 * `icon`: accepted for compatibility; not rendered (no decorative icon chips).
 * `trend`: small delta before the hint; `good` decides green/red.
 * `href`: the whole cell becomes a link (subtle hover fill).
 */
export function StatCard({
  label,
  value,
  hint,
  tone = "default",
  icon: _icon,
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
  void _icon;
  const TrendIcon = trend?.direction === "up" ? ArrowUpRight : trend?.direction === "down" ? ArrowDownRight : ArrowRight;
  const body = (
    <>
      <p className="truncate text-xs leading-4 font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 tabular text-xl leading-7 font-semibold tracking-[-0.01em] group-data-[size=sm]/stat-grid:mt-0.5 group-data-[size=sm]/stat-grid:text-[15px] group-data-[size=sm]/stat-grid:leading-6",
          valueTone[tone],
        )}
      >
        {value}
      </p>
      {hint || trend ? (
        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-4 text-muted-foreground">
          {trend ? (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 font-medium tabular",
                trend.good === undefined ? "text-muted-foreground" : trend.good ? "text-success" : "text-danger",
              )}
            >
              <TrendIcon className="size-3.5" aria-hidden />
              {trend.value}
            </span>
          ) : null}
          {hint ? <span className="min-w-0">{hint}</span> : null}
        </div>
      ) : null}
    </>
  );
  // Cells draw their own top/left hairline; StatGrid shifts the grid by -1px and clips,
  // so lines only appear *between* cells, however the row wraps.
  const classes = cn("block min-w-0 border-t border-l border-border px-4 py-3 group-data-[size=sm]/stat-grid:py-2.5", className);
  if (href) {
    return (
      <Link
        href={href}
        data-slot="stat-card"
        className={cn(
          classes,
          "transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset",
        )}
      >
        {body}
      </Link>
    );
  }
  return (
    <div data-slot="stat-card" className={classes}>
      {body}
    </div>
  );
}

const smCols: Record<number, string> = {
  1: "sm:grid-cols-1",
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-3",
  4: "sm:grid-cols-4",
  5: "sm:grid-cols-3 lg:grid-cols-5",
  6: "sm:grid-cols-3 xl:grid-cols-6",
};

/**
 * Summary strip: one bordered container divided into equal cells by hairlines.
 * Columns follow the number of children (2 per row on phones, all in one row from
 * `sm`, wrapping for 5–6). Pass `columns` to override. Legacy `grid-cols-*` classes in
 * `className` are dropped; everything else (margins, border overrides) goes to the container.
 * `size="sm"`: 15px values and tighter cells, for a strip nested inside another container
 * (e.g. plan totals inside a plan block on the consultant page).
 */
export function StatGrid({
  className,
  columns,
  size = "default",
  children,
}: {
  className?: string;
  columns?: 1 | 2 | 3 | 4 | 5 | 6;
  size?: "default" | "sm";
  children: React.ReactNode;
}) {
  const count = columns ?? Math.min(Math.max(Children.toArray(children).filter(Boolean).length, 1), 6);
  const tokens = (className ?? "").split(/\s+/).filter(Boolean);
  // Old call sites passed `sm:grid-cols-3 xl:grid-cols-3` / `grid-cols-2` to size the old card grid.
  // Column count is now derived from the children, so those hints are dropped; other classes stay.
  const outer = tokens.filter((token) => !/(^|:)grid-cols-/.test(token)).join(" ");
  return (
    <div data-slot="stat-grid" data-size={size} className={cn("group/stat-grid overflow-hidden rounded-lg border border-border bg-card", outer)}>
      {/* Phones: 2 per row; an odd last cell spans the row so no empty half-cell is left behind. */}
      <div
        className={cn(
          "-mt-px -ml-px grid",
          count === 1 ? "grid-cols-1" : "grid-cols-2 max-sm:[&>:last-child:nth-child(odd)]:col-span-2",
          smCols[count],
        )}
      >
        {children}
      </div>
    </div>
  );
}
