import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { amountToCents, centsToAmount, totalsByAccount } from "@/lib/actual-payment-totals";
import { actualPaymentTotalsForMonth, getOverview, listMonthInstalments, runReport } from "@/lib/queries";
import { summarizeMonth } from "@/lib/month-summary";
import { resetDb } from "./helpers";

// ---------------------------------------------------------------------------
// totalsByAccount (pure)
// ---------------------------------------------------------------------------

describe("totalsByAccount", () => {
  it("returns [] for no entries", () => {
    expect(totalsByAccount([])).toEqual([]);
  });

  it("keeps one account's currencies apart and two accounts in one currency apart", () => {
    const totals = totalsByAccount([
      { method: "Wire", currency: "USD", amount: "100.00" },
      { method: "Wire", currency: "CAD", amount: "200.00" },
      { method: "Wire", currency: "USD", amount: "50.50" },
      { method: "EFT", currency: "CAD", amount: "300.00" },
    ]);
    expect(totals).toEqual([
      { account: "EFT", currency: "CAD", amount: "300.00", entries: 1 },
      { account: "Wire", currency: "CAD", amount: "200.00", entries: 1 },
      { account: "Wire", currency: "USD", amount: "150.50", entries: 2 },
    ]);
  });

  it("sums exactly, without floating point error", () => {
    expect(
      totalsByAccount([
        { method: "Cash", currency: "USD", amount: "0.10" },
        { method: "Cash", currency: "USD", amount: "0.20" },
      ]),
    ).toEqual([{ account: "Cash", currency: "USD", amount: "0.30", entries: 2 }]);

    // Large INR amounts, beyond what a float holds exactly in cents.
    const big = "9999999999999.99"; // Decimal(15,2) maximum
    expect(
      totalsByAccount([
        { method: "Bank transfer", currency: "INR", amount: big },
        { method: "Bank transfer", currency: "INR", amount: big },
        { method: "Bank transfer", currency: "INR", amount: "0.01" },
        { method: "Bank transfer", currency: "INR", amount: "50000" },
        { method: "Bank transfer", currency: "INR", amount: "1000.5" },
      ]),
    ).toEqual([{ account: "Bank transfer", currency: "INR", amount: "20000000051000.49", entries: 5 }]);
  });

  it("groups entries with no account as their own row, sorted last", () => {
    const totals = totalsByAccount([
      { method: null, currency: "USD", amount: "1.00" },
      { method: "Zelle", currency: "USD", amount: "2.00" },
      { method: null, currency: "USD", amount: "3.00" },
      { method: null, currency: "CAD", amount: "4.00" },
      { method: "abc", currency: "USD", amount: "5.00" },
    ]);
    expect(totals).toEqual([
      { account: "abc", currency: "USD", amount: "5.00", entries: 1 },
      { account: "Zelle", currency: "USD", amount: "2.00", entries: 1 },
      { account: null, currency: "CAD", amount: "4.00", entries: 1 },
      { account: null, currency: "USD", amount: "4.00", entries: 2 },
    ]);
  });

  it("orders by account name case-insensitively, then by currency code", () => {
    const totals = totalsByAccount([
      { method: "wire", currency: "USD", amount: "1.00" },
      { method: "Cheque", currency: "INR", amount: "1.00" },
      { method: "Cheque", currency: "CAD", amount: "1.00" },
      { method: "bank transfer", currency: "EUR", amount: "1.00" },
      { method: "EFT", currency: "GBP", amount: "1.00" },
    ]);
    expect(totals.map((row) => [row.account, row.currency])).toEqual([
      ["bank transfer", "EUR"],
      ["Cheque", "CAD"],
      ["Cheque", "INR"],
      ["EFT", "GBP"],
      ["wire", "USD"],
    ]);
  });

  it("parses and formats amounts exactly", () => {
    expect(amountToCents("50000.00")).toBe(BigInt(5_000_000));
    expect(amountToCents("0.5")).toBe(BigInt(50));
    expect(amountToCents("7")).toBe(BigInt(700));
    expect(centsToAmount(BigInt(5_100_000))).toBe("51000.00");
    expect(centsToAmount(BigInt(5))).toBe("0.05");
    expect(() => amountToCents("1.234")).toThrow();
    expect(() => amountToCents("abc")).toThrow();
  });
});

// ---------------------------------------------------------------------------
// actualPaymentTotalsForMonth (database)
// ---------------------------------------------------------------------------

beforeEach(async () => {
  await resetDb();
});

let sequence = 0;

/** A consultant with one plan and one instalment due on dueDate; returns the instalment id. */
async function instalment(
  dueDate: string,
  options: { waived?: boolean; archived?: boolean; status?: "ACTIVE" | "CANCELLED"; receivedCents?: number } = {},
) {
  sequence += 1;
  const consultant = await prisma.consultant.create({
    data: { name: `Consultant ${sequence}`, currency: "CAD", archived: options.archived ?? false },
  });
  const plan = await prisma.paymentPlan.create({
    data: {
      consultantId: consultant.id,
      label: `Plan ${sequence}`,
      totalAmountCents: 100_000,
      currency: "CAD",
      firstPaymentDate: new Date(`${dueDate}T00:00:00Z`),
      status: options.status ?? "ACTIVE",
    },
  });
  const row = await prisma.instalment.create({
    data: {
      planId: plan.id,
      sequence: 1,
      dueDate: new Date(`${dueDate}T00:00:00Z`),
      amountDueCents: 100_000,
      amountReceivedCents: options.receivedCents ?? 0,
      dateReceived: options.receivedCents ? new Date(`${dueDate}T00:00:00Z`) : null,
      waived: options.waived ?? false,
    },
  });
  return row.id;
}

async function entry(instalmentId: string, method: string | null, currency: string, amount: string) {
  await prisma.actualPayment.create({ data: { instalmentId, method, currency, amount } });
}

describe("actualPaymentTotalsForMonth", () => {
  it("returns [] when the month has no entries", async () => {
    await instalment("2026-03-10");
    expect(await actualPaymentTotalsForMonth("2026-03")).toEqual([]);
  });

  it("totals the month page's instalments only, by account and currency", async () => {
    const first = await instalment("2026-03-01");
    const last = await instalment("2026-03-31");
    await entry(first, "Wire", "USD", "100.10");
    await entry(last, "Wire", "USD", "0.20");
    await entry(first, "Wire", "CAD", "5.00");
    await entry(last, "Bank transfer", "INR", "50000.00");
    await entry(last, "Bank transfer", "INR", "1000.00");
    await entry(first, null, "USD", "7.00");

    // Out of scope: other months, waived, archived consultant, cancelled plan.
    await entry(await instalment("2026-02-28"), "Wire", "USD", "1000.00");
    await entry(await instalment("2026-04-01"), "Wire", "USD", "1000.00");
    await entry(await instalment("2026-03-15", { waived: true }), "Wire", "USD", "1000.00");
    await entry(await instalment("2026-03-15", { archived: true }), "Wire", "USD", "1000.00");
    await entry(await instalment("2026-03-15", { status: "CANCELLED" }), "Wire", "USD", "1000.00");
    await entry(await instalment("2026-03-15", { archived: true }), "Archived only", "EUR", "9.00");

    expect(await actualPaymentTotalsForMonth("2026-03")).toEqual([
      { account: "Bank transfer", currency: "INR", amount: "51000.00", entries: 2 },
      { account: "Wire", currency: "CAD", amount: "5.00", entries: 1 },
      { account: "Wire", currency: "USD", amount: "100.30", entries: 2 },
      { account: null, currency: "USD", amount: "7.00", entries: 1 },
    ]);

    // Same result as the pure grouping over the entries on the month page's rows.
    const monthRows = await listMonthInstalments("2026-03");
    expect(totalsByAccount(monthRows.flatMap((row) => row.actualPayments))).toEqual(
      await actualPaymentTotalsForMonth("2026-03"),
    );
  });

  it("leaves the month, overview and report totals unchanged", async () => {
    const paid = await instalment("2026-03-05", { receivedCents: 100_000 });
    const partly = await instalment("2026-03-20", { receivedCents: 40_000 });
    await instalment("2026-04-05");

    const snapshot = async () => ({
      month: summarizeMonth(await listMonthInstalments("2026-03")),
      overview: await getOverview(),
      reports: await Promise.all(
        (["received", "missed", "all", "closed"] as const).map(async (view) => (await runReport({ view, basis: "due" })).totals),
      ),
    });

    const before = await snapshot();
    await entry(paid, "Wire", "USD", "999999.99");
    await entry(partly, "Bank transfer", "INR", "5000000.00");
    await entry(partly, null, "CAD", "12.34");
    expect(await actualPaymentTotalsForMonth("2026-03")).toHaveLength(3);
    const after = await snapshot();
    expect(JSON.stringify(after)).toBe(JSON.stringify(before));
  });
});
