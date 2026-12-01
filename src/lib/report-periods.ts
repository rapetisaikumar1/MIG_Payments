import { currentMonthISO, formatDisplayDate, formatMonthLabel, isDateOnly, monthRange, shiftMonth } from "@/lib/dates";
import type { ReportFilters } from "@/lib/queries";
import { filtersToQuery } from "@/lib/report-filters";

export type ReportPeriodId = "this-month" | "last-month" | "this-year" | "all";

type DateRange = { from?: string; to?: string };

export const REPORT_PERIODS: readonly { id: ReportPeriodId; label: string }[] = [
  { id: "this-month", label: "This month" },
  { id: "last-month", label: "Last month" },
  { id: "this-year", label: "This year" },
  { id: "all", label: "All dates" },
];

/**
 * The from/to dates of a preset period, relative to `month` (YYYY-MM, default: the current
 * month in the app time zone). "all" returns both keys as undefined, so spreading the result
 * over existing filters clears their dates.
 */
export function periodRange(id: ReportPeriodId, month: string = currentMonthISO()): { from?: string; to?: string } {
  switch (id) {
    case "this-month": {
      const range = monthRange(month);
      return { from: range.start, to: range.end };
    }
    case "last-month": {
      const range = monthRange(shiftMonth(month, -1));
      return { from: range.start, to: range.end };
    }
    case "this-year": {
      const year = monthRange(month).start.slice(0, 4);
      return { from: `${year}-01-01`, to: `${year}-12-31` };
    }
    case "all":
      return { from: undefined, to: undefined };
  }
}

/** Which preset (if any) exactly matches the range; "custom" otherwise. */
export function activePeriod(range: DateRange, month: string = currentMonthISO()): ReportPeriodId | "custom" {
  const from = range.from || undefined;
  const to = range.to || undefined;
  for (const period of REPORT_PERIODS) {
    const preset = periodRange(period.id, month);
    if (preset.from === from && preset.to === to) return period.id;
  }
  return "custom";
}

/** A short human label for a range: "December 2026", "2026", "Dec 3, 2026 – Jan 9, 2027", "All dates". */
export function describeRange(range: DateRange): string {
  const from = range.from && isDateOnly(range.from) ? range.from : undefined;
  const to = range.to && isDateOnly(range.to) ? range.to : undefined;
  if (!from && !to) return "All dates";
  if (!to) return `From ${formatDisplayDate(from!)}`;
  if (!from) return `Until ${formatDisplayDate(to)}`;
  if (from === to) return formatDisplayDate(from);

  const fromMonth = from.slice(0, 7);
  const monthOfFrom = monthRange(fromMonth);
  if (from === monthOfFrom.start && to === monthOfFrom.end) return formatMonthLabel(fromMonth);

  const year = from.slice(0, 4);
  if (from === `${year}-01-01` && to === `${year}-12-31`) return year;

  return `${formatDisplayDate(from)} – ${formatDisplayDate(to)}`;
}

/** Link to the reports page with the same filters over a preset period. */
export function periodHref(filters: ReportFilters, id: ReportPeriodId, month?: string): string {
  return `/reports?${filtersToQuery({ ...filters, ...periodRange(id, month) })}`;
}
