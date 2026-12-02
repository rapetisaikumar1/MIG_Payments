import Link from "next/link";
import type { Currency } from "@prisma/client";
import { X } from "lucide-react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Money } from "@/components/money";
import { StatCard, StatGrid } from "@/components/stat-card";
import { formatMoney } from "@/lib/money";
import {
  describeMonthFilter,
  monthFilterHref,
  type CurrencyTotals,
  type MonthFilter,
  type MonthShow,
  type MonthSummary,
} from "@/lib/month-summary";

const CURRENCIES: readonly Currency[] = ["USD", "CAD"];

// Inline filter links inside a summary cell. Calm: no fill, underline marks hover/selection.
const linkBase =
  "rounded-sm underline-offset-4 outline-none transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring/40";
const linkActive = "underline decoration-2";

function isActive(filter: MonthFilter, currency: Currency, show: MonthShow) {
  return filter !== null && filter.currency === currency && filter.show === show;
}

function CurrencyCell({
  month,
  currency,
  totals,
  filter,
}: {
  month: string;
  currency: Currency;
  totals: CurrencyTotals;
  filter: MonthFilter;
}) {
  const allActive = isActive(filter, currency, "all");
  const receivedActive = isActive(filter, currency, "received");
  const outstandingActive = isActive(filter, currency, "outstanding");
  const cellSelected = filter !== null && filter.currency === currency;

  return (
    <div
      data-slot="stat-card"
      data-selected={cellSelected ? "true" : undefined}
      className={cn(
        "block min-w-0 border-t border-l border-border px-4 py-3 group-data-[size=sm]/stat-grid:py-2.5",
        cellSelected && "bg-primary-soft/50",
      )}
    >
      <p className="truncate text-xs leading-4 font-medium text-muted-foreground">Due · {currency}</p>
      <p className="mt-1 tabular text-xl leading-7 font-semibold tracking-[-0.01em] group-data-[size=sm]/stat-grid:mt-0.5 group-data-[size=sm]/stat-grid:text-[15px] group-data-[size=sm]/stat-grid:leading-6">
        <Link
          href={monthFilterHref(month, { currency, show: "all" })}
          aria-current={allActive ? "true" : undefined}
          aria-label={`Show all ${currency} instalments due this month (${formatMoney(totals.dueCents, currency)})`}
          title={`Show all ${currency} instalments`}
          className={cn(linkBase, allActive ? cn(linkActive, "text-primary") : "text-foreground")}
        >
          <Money cents={totals.dueCents} currency={currency} />
        </Link>
      </p>
      {/* Stacked until the cell is wide enough for both on one line, so the "·" never dangles. */}
      <div className="mt-0.5 flex flex-col items-start gap-y-0.5 text-xs leading-4 text-muted-foreground xl:flex-row xl:items-center xl:gap-x-1.5">
        <Link
          href={monthFilterHref(month, { currency, show: "received" })}
          aria-current={receivedActive ? "true" : undefined}
          aria-label={`Show received payments in ${currency} (${formatMoney(totals.receivedCents, currency)})`}
          title={`Show received payments in ${currency}`}
          className={cn(linkBase, "whitespace-nowrap", receivedActive ? cn(linkActive, "text-primary") : "hover:text-foreground")}
        >
          Received <Money cents={totals.receivedCents} currency={currency} />
        </Link>
        <span aria-hidden className="hidden xl:inline">·</span>
        <Link
          href={monthFilterHref(month, { currency, show: "outstanding" })}
          aria-current={outstandingActive ? "true" : undefined}
          aria-label={`Show instalments with money left to pay in ${currency} (${formatMoney(totals.leftCents, currency)})`}
          title={`Show instalments with money left to pay in ${currency}`}
          className={cn(
            linkBase,
            // Red only while money is still owed (colour means status; a settled month reads neutral).
            "whitespace-nowrap",
            totals.leftCents > 0 ? "text-danger" : "hover:text-foreground",
            outstandingActive && cn(linkActive, totals.leftCents > 0 ? null : "text-primary"),
          )}
        >
          Left to pay <Money cents={totals.leftCents} currency={currency} className="font-medium" />
        </Link>
      </div>
    </div>
  );
}

/**
 * The "This month" summary strip. Each currency cell holds three filter links
 * (Due → all, Received, Left to pay); the link matching the active filter is
 * underlined with aria-current, and its cell gets the primary-soft "selected" fill.
 */
export function MonthSummaryStrip({
  month,
  summary,
  filter,
  rowCount,
  className,
}: {
  month: string;
  summary: MonthSummary;
  filter: MonthFilter;
  rowCount: number;
  className?: string;
}) {
  return (
    <StatGrid className={className} columns={3}>
      {CURRENCIES.map((currency) => (
        <CurrencyCell key={currency} month={month} currency={currency} totals={summary[currency]} filter={filter} />
      ))}
      <StatCard
        label="Missed in this month"
        value={String(summary.missed)}
        tone={summary.missed ? "danger" : "default"}
        hint={`${rowCount} ${rowCount === 1 ? "instalment" : "instalments"} on the list`}
      />
    </StatGrid>
  );
}

/** Slim "Showing <filter> · n of m instalments  [Show all]" row above the table. Null when unfiltered. */
export function MonthFilterBar({
  month,
  filter,
  shown,
  total,
  className,
}: {
  month: string;
  filter: MonthFilter;
  shown: number;
  total: number;
  className?: string;
}) {
  if (!filter) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]", className)}>
      <span className="text-foreground">Showing</span>
      <Badge variant="primary">{describeMonthFilter(filter)}</Badge>
      <span className="text-muted-foreground tabular">
        · {shown} of {total} instalments
      </span>
      <Link href={monthFilterHref(month, null)} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "ml-auto")}>
        <X aria-hidden />
        Show all
      </Link>
    </div>
  );
}
