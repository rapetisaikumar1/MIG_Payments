// Account-wise totals of reference-only actual payment entries.
//
// Reference only: these totals are shown on their own and never feed any amount, total,
// status, report or verification elsewhere in the app. Pure (no Prisma, no React), so it is
// safe to import from client components.

/** One row per (account, currency): amounts are never summed across currencies. */
export type AccountTotal = {
  /** The account name as entered on the entries; null for legacy entries with no account. */
  account: string | null;
  /** The 3-letter currency code as entered. */
  currency: string;
  /** Exact sum with two decimals, e.g. "51000.00". */
  amount: string;
  /** Number of entries in this group. */
  entries: number;
};

const AMOUNT_PATTERN = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;

/** Parses "50000.00" (or "50000", "0.5") into integer cents, exactly. */
export function amountToCents(amount: string): bigint {
  const match = AMOUNT_PATTERN.exec(amount.trim());
  if (!match) throw new Error(`Invalid amount: ${JSON.stringify(amount)}`);
  const [, minus, whole, fraction = ""] = match;
  const cents = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
  return minus ? -cents : cents;
}

/** Formats integer cents as a plain two-decimal string, e.g. 5100000n -> "51000.00". */
export function centsToAmount(cents: bigint): string {
  const negative = cents < BigInt(0);
  const abs = negative ? -cents : cents;
  const hundred = BigInt(100);
  const whole = (abs / hundred).toString();
  const fraction = (abs % hundred).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole}.${fraction}`;
}

function compareText(a: string, b: string): number {
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  if (la !== lb) return la < lb ? -1 : 1;
  if (a !== b) return a < b ? -1 : 1;
  return 0;
}

/** Account name (case-insensitive, null "no account" last), then currency code. */
export function compareAccountTotals(a: Pick<AccountTotal, "account" | "currency">, b: Pick<AccountTotal, "account" | "currency">): number {
  if (a.account !== b.account) {
    if (a.account === null) return 1;
    if (b.account === null) return -1;
    const byAccount = compareText(a.account, b.account);
    if (byAccount !== 0) return byAccount;
  }
  return compareText(a.currency, b.currency);
}

/** Sorts a copy of the rows in the standard order (see compareAccountTotals). */
export function sortAccountTotals(rows: readonly AccountTotal[]): AccountTotal[] {
  return [...rows].sort(compareAccountTotals);
}

/**
 * Groups entries by (account, currency) and sums each group exactly (integer cents with
 * BigInt, no floats). Sorted by account name (case-insensitive, null last), then currency.
 */
export function totalsByAccount(
  entries: readonly { method: string | null; currency: string; amount: string }[],
): AccountTotal[] {
  const groups = new Map<string, { account: string | null; currency: string; cents: bigint; entries: number }>();
  for (const entry of entries) {
    const key = JSON.stringify([entry.method, entry.currency]);
    const cents = amountToCents(entry.amount);
    const group = groups.get(key);
    if (group) {
      group.cents += cents;
      group.entries += 1;
    } else {
      groups.set(key, { account: entry.method, currency: entry.currency, cents, entries: 1 });
    }
  }
  return sortAccountTotals(
    [...groups.values()].map((group) => ({
      account: group.account,
      currency: group.currency,
      amount: centsToAmount(group.cents),
      entries: group.entries,
    })),
  );
}
