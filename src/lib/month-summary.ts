import type { Currency } from "@prisma/client";
import type { InstalmentStatus } from "@/lib/instalment-status";

/**
 * Summary strip and filters for the "This month" page.
 * Pure helpers: no React, no database. Rows come from listMonthInstalments.
 */

/** Which rows of one currency to show: all of them, those with money in, or those still owing. */
export type MonthShow = "all" | "received" | "outstanding";

/** null means no filter (every row on the list). */
export type MonthFilter = { currency: Currency; show: MonthShow } | null;

/** The fields of a month row these helpers need. */
export type MonthSummaryRow = {
  currency: Currency;
  amountDueCents: number;
  amountReceivedCents: number;
  outstandingCents: number;
  status: InstalmentStatus;
};

export type CurrencyTotals = {
  /** Sum of amountDueCents. */
  dueCents: number;
  /** Sum of amountReceivedCents. */
  receivedCents: number;
  /** "Left to pay" = Total Due − Total Received, never shown negative (an overpayment clamps to 0). */
  leftCents: number;
  /** Rows in this currency (what "all" shows). */
  count: number;
  /** Rows matching "received". */
  receivedCount: number;
  /** Rows matching "outstanding". */
  outstandingCount: number;
};

/** missed = rows with status "MISSED" (overdue), across both currencies. */
export type MonthSummary = { USD: CurrencyTotals; CAD: CurrencyTotals; missed: number };

const SHOWS: readonly MonthShow[] = ["all", "received", "outstanding"];
const CURRENCIES: readonly Currency[] = ["USD", "CAD"];

const SHOW_LABELS: Record<MonthShow, string> = {
  all: "Due",
  received: "Received",
  outstanding: "Left to pay",
};

function emptyTotals(): CurrencyTotals {
  return { dueCents: 0, receivedCents: 0, leftCents: 0, count: 0, receivedCount: 0, outstandingCount: 0 };
}

/** Any money in, fully or partly paid. */
export function isReceivedRow(row: MonthSummaryRow): boolean {
  return row.amountReceivedCents > 0;
}

/** Still owing: unpaid, partially paid or overdue. Paid and waived rows never are. */
export function isOutstandingRow(row: MonthSummaryRow): boolean {
  return row.status !== "PAID" && row.status !== "WAIVED" && row.outstandingCents > 0;
}

export function summarizeMonth(rows: readonly MonthSummaryRow[]): MonthSummary {
  const summary: MonthSummary = { USD: emptyTotals(), CAD: emptyTotals(), missed: 0 };
  for (const row of rows) {
    const totals = summary[row.currency];
    totals.dueCents += row.amountDueCents;
    totals.receivedCents += row.amountReceivedCents;
    totals.count += 1;
    if (isReceivedRow(row)) totals.receivedCount += 1;
    if (isOutstandingRow(row)) totals.outstandingCount += 1;
    if (row.status === "MISSED") summary.missed += 1;
  }
  // Clamp per currency, after summing, so one overpaid row does not hide what others still owe.
  for (const currency of CURRENCIES) {
    const totals = summary[currency];
    totals.leftCents = Math.max(0, totals.dueCents - totals.receivedCents);
  }
  return summary;
}

export function matchesMonthFilter(row: MonthSummaryRow, filter: MonthFilter): boolean {
  if (!filter) return true;
  if (row.currency !== filter.currency) return false;
  if (filter.show === "received") return isReceivedRow(row);
  if (filter.show === "outstanding") return isOutstandingRow(row);
  return true;
}

/**
 * Reads ?currency=USD&show=received. The currency must be exactly "USD" or "CAD"
 * (anything else means no filter); a missing or unknown show falls back to "all".
 */
export function parseMonthFilter(params: { currency?: string; show?: string }): MonthFilter {
  const currency = CURRENCIES.find((c) => c === params.currency);
  if (!currency) return null;
  const show = SHOWS.find((s) => s === params.show) ?? "all";
  return { currency, show };
}

/** Link to the month, with the filter when one is set (show is always spelled out). */
export function monthFilterHref(month: string, filter: MonthFilter): string {
  const query = new URLSearchParams({ month });
  if (filter) {
    query.set("currency", filter.currency);
    query.set("show", filter.show);
  }
  return `/dashboard?${query.toString()}`;
}

/** "Due · USD", "Received · USD", "Left to pay · CAD". */
export function describeMonthFilter(filter: Exclude<MonthFilter, null>): string {
  return `${SHOW_LABELS[filter.show]} · ${filter.currency}`;
}
