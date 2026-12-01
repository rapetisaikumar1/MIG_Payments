import { cn } from "cn";
import { SegmentedLinks } from "@/components/link-tabs";
import { currentMonthISO } from "@/lib/dates";
import type { ReportFilters } from "@/lib/queries";
import { REPORT_PERIODS, activePeriod, describeRange, periodHref } from "@/lib/report-periods";

/**
 * One row between the view tabs and the summary strip: the active date range as quiet text
 * on the left, preset periods on the right. Stacks on phones with the presets full width.
 */
export function ReportPeriodBar({ filters, className }: { filters: ReportFilters; className?: string }) {
  const month = currentMonthISO();
  const range = { from: filters.from, to: filters.to };
  const hasRange = Boolean(filters.from || filters.to);
  // The missed view always filters on the due date, whatever the basis says.
  const basis = filters.view === "missed" ? "due" : filters.basis;

  return (
    <div className={cn("flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4", className)}>
      <p className="min-w-0 text-[13px] leading-5">
        <span className="font-medium text-foreground tabular">{describeRange(range)}</span>
        {hasRange ? (
          <span className="text-muted-foreground"> {basis === "due" ? "by due date" : "by date received"}</span>
        ) : null}
      </p>
      <SegmentedLinks
        label="Period"
        active={activePeriod(range, month)}
        items={REPORT_PERIODS.map((period) => ({
          id: period.id,
          label: period.label,
          href: periodHref(filters, period.id, month),
        }))}
        className="sm:shrink-0"
      />
    </div>
  );
}
