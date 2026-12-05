import { describe, expect, it } from "vitest";
import {
  describeMonthFilter,
  isOutstandingRow,
  isReceivedRow,
  matchesMonthFilter,
  monthFilterHref,
  parseMonthFilter,
  summarizeMonth,
  type CurrencyTotals,
  type MonthFilter,
  type MonthShow,
  type MonthSummary,
  type MonthSummaryRow,
} from "@/lib/month-summary";

/** One currency's totals (without its code); fails the test if the currency is missing. */
function totalsFor(summary: MonthSummary, code: string): CurrencyTotals {
  const entry = summary.currencies.find((currency) => currency.code === code);
  if (!entry) throw new Error(`No ${code} totals`);
  const { dueCents, receivedCents, leftCents, count, receivedCount, outstandingCount } = entry;
  return { dueCents, receivedCents, leftCents, count, receivedCount, outstandingCount };
}

function row(overrides: Partial<MonthSummaryRow>): MonthSummaryRow {
  const base = { currency: "USD", amountDueCents: 10_000, amountReceivedCents: 0, status: "PENDING" } as const;
  const merged = { ...base, ...overrides };
  return {
    ...merged,
    outstandingCents: overrides.outstandingCents ?? Math.max(0, merged.amountDueCents - merged.amountReceivedCents),
  };
}

const rows: MonthSummaryRow[] = [
  row({ currency: "USD", status: "PENDING" }), // 100.00 due, nothing in
  row({ currency: "USD", amountReceivedCents: 4_000, status: "PARTIAL" }), // partial
  row({ currency: "USD", amountReceivedCents: 10_000, status: "PAID" }), // paid in full
  row({ currency: "USD", status: "MISSED" }), // overdue, nothing in
  row({ currency: "USD", amountReceivedCents: 2_500, status: "MISSED" }), // overdue, partly paid
  row({ currency: "CAD", amountDueCents: 20_000, amountReceivedCents: 5_000, status: "PARTIAL" }),
  row({ currency: "CAD", amountDueCents: 20_000, status: "WAIVED" }), // written off
];

describe("summarizeMonth", () => {
  it("totals due, received and left to pay per currency, including partials", () => {
    const summary = summarizeMonth(rows);
    expect(totalsFor(summary, "USD")).toEqual({
      dueCents: 50_000,
      receivedCents: 16_500,
      leftCents: 33_500,
      count: 5,
      receivedCount: 3,
      outstandingCount: 4,
    });
    expect(totalsFor(summary, "CAD")).toEqual({
      dueCents: 40_000,
      receivedCents: 5_000,
      leftCents: 35_000,
      count: 2,
      receivedCount: 1,
      outstandingCount: 1,
    });
    expect(summary.missed).toBe(2);
  });

  it("lists USD and CAD first, then other codes alphabetically", () => {
    expect(summarizeMonth(rows).currencies.map((currency) => currency.code)).toEqual(["USD", "CAD"]);
    expect(
      summarizeMonth([row({ currency: "INR" }), row({ currency: "EUR" }), row({ currency: "CAD" })]).currencies.map(
        (currency) => currency.code,
      ),
    ).toEqual(["USD", "CAD", "EUR", "INR"]);
  });

  it("gives a third currency (INR) its own totals and leaves USD and CAD unchanged", () => {
    const withInr = [
      ...rows,
      row({ currency: "INR", amountDueCents: 5_000_000, amountReceivedCents: 1_000_000, status: "PARTIAL" }),
      row({ currency: "INR", amountDueCents: 5_000_000, status: "MISSED" }),
    ];
    const summary = summarizeMonth(withInr);
    const before = summarizeMonth(rows);
    expect(totalsFor(summary, "USD")).toEqual(totalsFor(before, "USD"));
    expect(totalsFor(summary, "CAD")).toEqual(totalsFor(before, "CAD"));
    expect(totalsFor(summary, "INR")).toEqual({
      dueCents: 10_000_000,
      receivedCents: 1_000_000,
      leftCents: 9_000_000,
      count: 2,
      receivedCount: 1,
      outstandingCount: 2,
    });
    expect(summary.currencies.map((currency) => currency.code)).toEqual(["USD", "CAD", "INR"]);
    // missed is a row count across every currency.
    expect(summary.missed).toBe(3);
    const inrRows = withInr.filter((r) => matchesMonthFilter(r, { currency: "INR", show: "outstanding" }));
    expect(inrRows).toHaveLength(2);
  });

  it("returns zeroed totals for an empty month", () => {
    const summary = summarizeMonth([]);
    expect(totalsFor(summary, "USD")).toEqual({ dueCents: 0, receivedCents: 0, leftCents: 0, count: 0, receivedCount: 0, outstandingCount: 0 });
    expect(totalsFor(summary, "CAD").leftCents).toBe(0);
    expect(summary.missed).toBe(0);
  });

  it("clamps left to pay at 0 per currency when a currency is overpaid", () => {
    const summary = summarizeMonth([
      row({ currency: "CAD", amountDueCents: 10_000, amountReceivedCents: 15_000, outstandingCents: 0, status: "PAID" }),
      row({ currency: "USD", amountDueCents: 10_000, status: "PENDING" }),
    ]);
    expect(totalsFor(summary, "CAD").receivedCents).toBe(15_000);
    expect(totalsFor(summary, "CAD").leftCents).toBe(0);
    expect(totalsFor(summary, "CAD").outstandingCount).toBe(0);
    // The CAD overpayment does not reduce what USD still owes.
    expect(totalsFor(summary, "USD").leftCents).toBe(10_000);
  });

  it("nets an overpaid row against other rows of the same currency (Total Due − Total Received)", () => {
    const summary = summarizeMonth([
      row({ amountDueCents: 10_000, amountReceivedCents: 12_000, outstandingCents: 0, status: "PAID" }),
      row({ amountDueCents: 10_000, status: "PENDING" }),
    ]);
    expect(totalsFor(summary, "USD").leftCents).toBe(8_000);
    expect(totalsFor(summary, "USD").outstandingCount).toBe(1);
  });
});

describe("row predicates", () => {
  it("counts fully and partly paid rows as received", () => {
    expect(isReceivedRow(row({ amountReceivedCents: 10_000, status: "PAID" }))).toBe(true);
    expect(isReceivedRow(row({ amountReceivedCents: 1, status: "PARTIAL" }))).toBe(true);
    expect(isReceivedRow(row({ amountReceivedCents: 3_000, status: "MISSED" }))).toBe(true);
    expect(isReceivedRow(row({ status: "PENDING" }))).toBe(false);
  });

  it("treats unpaid, partial and overdue rows as outstanding, never paid or waived", () => {
    expect(isOutstandingRow(row({ status: "PENDING" }))).toBe(true);
    expect(isOutstandingRow(row({ amountReceivedCents: 4_000, status: "PARTIAL" }))).toBe(true);
    expect(isOutstandingRow(row({ status: "MISSED" }))).toBe(true);
    expect(isOutstandingRow(row({ amountReceivedCents: 10_000, status: "PAID" }))).toBe(false);
    expect(isOutstandingRow(row({ status: "WAIVED" }))).toBe(false);
    // Even if a stale outstanding amount is still on a paid/waived row.
    expect(isOutstandingRow(row({ status: "PAID", outstandingCents: 500 }))).toBe(false);
    expect(isOutstandingRow(row({ status: "WAIVED", outstandingCents: 500 }))).toBe(false);
    // Nothing left to collect.
    expect(isOutstandingRow(row({ status: "PENDING", outstandingCents: 0 }))).toBe(false);
  });
});

describe("matchesMonthFilter", () => {
  it("lets every row through with no filter", () => {
    expect(rows.every((r) => matchesMonthFilter(r, null))).toBe(true);
  });

  it("requires the currency to match", () => {
    const usd = row({ currency: "USD" });
    expect(matchesMonthFilter(usd, { currency: "CAD", show: "all" })).toBe(false);
    expect(matchesMonthFilter(usd, { currency: "USD", show: "all" })).toBe(true);
  });

  it("has counts that match the filtered rows", () => {
    const summary = summarizeMonth(rows);
    const expected: Record<MonthShow, "count" | "receivedCount" | "outstandingCount"> = {
      all: "count",
      received: "receivedCount",
      outstanding: "outstandingCount",
    };
    for (const currency of ["USD", "CAD"] as const) {
      for (const show of ["all", "received", "outstanding"] as const) {
        const shown = rows.filter((r) => matchesMonthFilter(r, { currency, show }));
        expect(shown.length, `${currency} ${show}`).toBe(totalsFor(summary, currency)[expected[show]]);
      }
    }
  });
});

describe("parseMonthFilter", () => {
  it("reads a valid currency and show", () => {
    expect(parseMonthFilter({ currency: "USD", show: "received" })).toEqual({ currency: "USD", show: "received" });
    expect(parseMonthFilter({ currency: "CAD", show: "outstanding" })).toEqual({ currency: "CAD", show: "outstanding" });
    expect(parseMonthFilter({ currency: "CAD", show: "all" })).toEqual({ currency: "CAD", show: "all" });
    expect(parseMonthFilter({ currency: "INR", show: "received" })).toEqual({ currency: "INR", show: "received" });
    expect(parseMonthFilter({ currency: "EUR" })).toEqual({ currency: "EUR", show: "all" });
  });

  it("needs the currency spelled exactly", () => {
    expect(parseMonthFilter({ currency: "usd", show: "received" })).toBeNull();
    expect(parseMonthFilter({ currency: "US", show: "received" })).toBeNull();
    expect(parseMonthFilter({ currency: "USDX", show: "received" })).toBeNull();
    expect(parseMonthFilter({ currency: " INR", show: "received" })).toBeNull();
    expect(parseMonthFilter({ currency: "", show: "received" })).toBeNull();
    expect(parseMonthFilter({ currency: "toString" })).toBeNull();
  });

  it("returns null without a currency, whatever show says", () => {
    expect(parseMonthFilter({})).toBeNull();
    expect(parseMonthFilter({ show: "received" })).toBeNull();
  });

  it("falls back to all for a missing or unknown show", () => {
    expect(parseMonthFilter({ currency: "USD" })).toEqual({ currency: "USD", show: "all" });
    expect(parseMonthFilter({ currency: "USD", show: "bogus" })).toEqual({ currency: "USD", show: "all" });
    expect(parseMonthFilter({ currency: "USD", show: "Received" })).toEqual({ currency: "USD", show: "all" });
  });
});

describe("monthFilterHref", () => {
  it("links to the month alone with no filter", () => {
    expect(monthFilterHref("2026-12", null)).toBe("/dashboard?month=2026-12");
  });

  it("always includes show when a filter is set", () => {
    expect(monthFilterHref("2026-12", { currency: "USD", show: "received" })).toBe(
      "/dashboard?month=2026-12&currency=USD&show=received",
    );
    expect(monthFilterHref("2026-12", { currency: "CAD", show: "all" })).toBe("/dashboard?month=2026-12&currency=CAD&show=all");
  });

  it("round-trips through parseMonthFilter", () => {
    const filters: MonthFilter[] = [null];
    for (const currency of ["USD", "CAD", "INR"] as const) {
      for (const show of ["all", "received", "outstanding"] as const) filters.push({ currency, show });
    }
    for (const filter of filters) {
      const query = new URL(monthFilterHref("2026-12", filter), "http://localhost").searchParams;
      expect(query.get("month")).toBe("2026-12");
      expect(
        parseMonthFilter({ currency: query.get("currency") ?? undefined, show: query.get("show") ?? undefined }),
      ).toEqual(filter);
    }
  });
});

describe("describeMonthFilter", () => {
  it("names the filter the way the summary strip labels it", () => {
    expect(describeMonthFilter({ currency: "USD", show: "all" })).toBe("Due · USD");
    expect(describeMonthFilter({ currency: "USD", show: "received" })).toBe("Received · USD");
    expect(describeMonthFilter({ currency: "CAD", show: "outstanding" })).toBe("Left to pay · CAD");
    expect(describeMonthFilter({ currency: "INR", show: "received" })).toBe("Received · INR");
  });
});
