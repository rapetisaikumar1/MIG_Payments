/**
 * Ordering of currency codes wherever amounts are shown per currency (overview, This month,
 * reports, CSV). Pure and client-safe: no database, no Prisma.
 *
 * Amounts in different currencies are never added together; each code gets its own bucket.
 */

/** A 3-letter currency code from the managed Currencies list, e.g. "USD", "INR". */
export type CurrencyCode = string;

/** Always listed first, in this order, and always shown (with zero totals) on the totals screens. */
export const BASE_CURRENCIES = ["USD", "CAD"] as const;

const CURRENCY_CODE = /^[A-Z]{3}$/;

/** True for a well-formed currency code (three uppercase letters). Says nothing about the list. */
export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return typeof value === "string" && CURRENCY_CODE.test(value);
}

function rank(code: string): number {
  const index = (BASE_CURRENCIES as readonly string[]).indexOf(code);
  return index === -1 ? BASE_CURRENCIES.length : index;
}

/** Unique codes: USD, then CAD, then every other code alphabetically. */
export function sortCurrencyCodes(codes: Iterable<string>): CurrencyCode[] {
  return [...new Set(codes)].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
}

/** USD and CAD (always) plus the given codes, in sortCurrencyCodes order. */
export function withBaseCurrencies(codes: Iterable<string>): CurrencyCode[] {
  return sortCurrencyCodes([...BASE_CURRENCIES, ...codes]);
}
