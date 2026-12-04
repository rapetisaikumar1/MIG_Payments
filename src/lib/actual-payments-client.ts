/**
 * Pure helpers for "actual payment" entries: what was really paid against an instalment, in any
 * currency and by which method (e.g. INR 50,000.00 by bank transfer + CAD 300.00 in cash against a
 * USD 1,000.00 instalment).
 *
 * These entries are reference only. Nothing here sums, converts or compares them with the
 * instalment amount, and nothing else in the app may count them in a total or a status.
 * No "use client": server pages format saved entries with the same helpers.
 */

/** An active currency the user can pick ({ code: "INR", name: "Indian rupee" }). */
export type CurrencyChoice = { code: string; name: string };

/**
 * A saved entry as the server returns it: amount has two decimals and no grouping ("50000.00").
 * `method` is the payment method name; null on entries saved before entries had a method.
 */
export type SavedActualPayment = { id: string; method: string | null; currency: string; amount: string };

/** Most entries one instalment can hold (the server enforces the same limit). */
export const MAX_ACTUAL_PAYMENTS = 20;

/**
 * The amount typed by the user as a plain decimal with two places ("50,000" → "50000.00"),
 * or null when it isn't a non-negative number with at most two decimals. Commas and spaces
 * are allowed as grouping.
 */
export function normalizeActualAmount(value: string): string | null {
  const trimmed = value.trim();
  // Same rule as the server: commas only as thousands (1,000,000) or Indian (10,00,000) grouping.
  if (/\s/.test(trimmed)) return null;
  if (trimmed.includes(",") && !/^\d{1,3}(?:,\d{2})*,\d{3}(?:\.\d{0,2})?$|^\d{1,3}(?:,\d{3})+(?:\.\d{0,2})?$/.test(trimmed)) return null;
  const cleaned = trimmed.replace(/,/g, "");
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(cleaned) ?? /^()\.(\d{1,2})$/.exec(cleaned);
  if (!match) return null;
  const whole = (match[1] || "0").replace(/^0+(?=\d)/, "");
  const fraction = (match[2] ?? "").padEnd(2, "0");
  return `${whole}.${fraction}`;
}

/** Most digits before the decimal point the server accepts (DECIMAL(15,2)). */
const MAX_WHOLE_DIGITS = 13;

/**
 * Why a typed amount can't be saved ("must be more than zero"), or null when it can.
 * Checks the same rules as the server, so a bad entry is caught before anything is sent.
 */
export function actualAmountProblem(value: string): string | null {
  const amount = normalizeActualAmount(value);
  if (amount === null) {
    const cleaned = value.replace(/[,\s]/g, "");
    if (/^-/.test(cleaned)) return "must be more than zero";
    if (/^\d*\.\d{3,}$/.test(cleaned)) return "can have at most two decimal places";
    return "must be a number, like 50,000.00";
  }
  if (/^0+\.00$/.test(amount)) return "must be more than zero";
  if (amount.split(".")[0].length > MAX_WHOLE_DIGITS) return "is too large";
  return null;
}

/** "50000.00" → "50,000.00" (thousands grouped, two decimals). Unparseable input is returned as is. */
export function groupActualAmount(amount: string): string {
  const normalized = normalizeActualAmount(amount);
  if (normalized === null) return amount;
  const [whole, fraction] = normalized.split(".");
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${fraction}`;
}

/** One entry the app's Money way: "INR 50,000.00". Each entry stands alone; never combine them. */
export function formatActualPayment(entry: { currency: string; amount: string }): string {
  return `${entry.currency} ${groupActualAmount(entry.amount)}`;
}

/**
 * One entry with its method, for tooltips and plain text: "INR 50,000.00 · Bank transfer"
 * (just the amount when the entry has no method).
 */
export function formatActualPaymentWithMethod(entry: { currency: string; amount: string; method?: string | null }): string {
  const amount = formatActualPayment(entry);
  return entry.method ? `${amount} · ${entry.method}` : amount;
}

/** Saved entries on one line ("INR 50,000.00 · CAD 300.00"), or null when there are none. */
export function formatActualPayments(entries: { currency: string; amount: string }[]): string | null {
  return entries.length ? entries.map(formatActualPayment).join(" · ") : null;
}
