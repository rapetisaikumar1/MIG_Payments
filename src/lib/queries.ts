import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDateOnly, monthRange, parseDateOnly, todayISO } from "@/lib/dates";
import { CLOSURE_REASON_LABELS } from "@/lib/closure";
import type { InstalmentStatus } from "@/lib/instalment-status";
import { sortAccountTotals, type AccountTotal } from "@/lib/actual-payment-totals";
import { isCurrencyCode, withBaseCurrencies, type CurrencyCode } from "@/lib/currency-order";
import {
  actualPaymentsText,
  toConsultantView,
  toInstalmentView,
  toPlanView,
  type ActualPaymentView,
  type InstalmentView,
} from "@/lib/serialize";

const proofInclude = {
  proofs: { orderBy: { createdAt: "asc" as const } },
  recordedBy: { select: { id: true, name: true } },
  verifiedBy: { select: { id: true, name: true } },
};

const instalmentInclude = {
  plan: { include: { consultant: true, closedBy: { select: { name: true } } } },
  ...proofInclude,
} satisfies Prisma.InstalmentInclude;

// Reference-only actual payment entries. Loaded for display only (the month list, the
// consultant page, reports and their CSV, the verification queue); never added into any
// amount, total, status or verification. The overview does not load them.
const actualPaymentsInclude = {
  actualPayments: { orderBy: [{ position: "asc" as const }, { createdAt: "asc" as const }] },
} satisfies Prisma.InstalmentInclude;

export type ReportRow = {
  instalmentId: string;
  consultantId: string;
  consultantName: string;
  // Legacy contact details: no longer collected, only exported (CSV) for consultants that still have them.
  phone: string | null;
  email: string | null;
  /** The plan's 3-letter currency code (from the Currencies list). */
  currency: CurrencyCode;
  planId: string;
  planLabel: string;
  sequence: number;
  dueDate: string;
  amountDueCents: number;
  amountReceivedCents: number;
  outstandingCents: number;
  dateReceived: string | null;
  method: string | null;
  reference: string | null;
  notes: string | null;
  status: InstalmentStatus;
  verificationStatus: InstalmentView["verificationStatus"];
  recordedByName: string | null;
  verifiedByName: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  proofCount: number;
  proofLinks: string;
  closureStatus: string;
  closureReason: string | null;
  closureDate: string | null;
  closedByName: string | null;
  writtenOffCents: number;
  /**
   * Reference-only actual payment entries, in display order (empty where the query does not
   * load them, e.g. the overview). Display only: never part of any amount or total.
   */
  actualPayments: ActualPaymentView[];
};

// Proofs and recorder/verifier/closer are optional so callers that never show them
// (the overview) can skip loading them; those fields then read as empty.
type ReportSource = Parameters<typeof toInstalmentView>[0] & {
  plan: Prisma.PaymentPlanGetPayload<{ include: { consultant: true } }> & { closedBy?: { name: string } | null };
};

function toReportRow(row: ReportSource, today: string): ReportRow {
  const view = toInstalmentView(row, today);
  return {
    instalmentId: row.id,
    consultantId: row.plan.consultantId,
    consultantName: row.plan.consultant.name,
    phone: row.plan.consultant.phone,
    email: row.plan.consultant.email,
    currency: row.plan.currency,
    planId: row.planId,
    planLabel: row.plan.label,
    sequence: view.sequence,
    dueDate: view.dueDate,
    amountDueCents: view.amountDueCents,
    amountReceivedCents: view.amountReceivedCents,
    outstandingCents: view.outstandingCents,
    dateReceived: view.dateReceived,
    method: view.method,
    reference: view.reference,
    notes: view.notes,
    status: view.status,
    verificationStatus: view.verificationStatus,
    recordedByName: view.recordedByName,
    verifiedByName: view.verifiedByName,
    verifiedAt: view.verifiedAt,
    rejectionReason: view.rejectionReason,
    proofCount: view.proofs.length,
    proofLinks: view.proofs.map((proof) => proof.driveUrl).filter(Boolean).join(" "),
    closureStatus: row.plan.status === "CLOSED_EARLY" ? "Closed early" : row.plan.status,
    closureReason: row.plan.closureReason ? CLOSURE_REASON_LABELS[row.plan.closureReason] : null,
    closureDate: row.plan.closureDate ? formatDateOnly(row.plan.closureDate) : null,
    closedByName: row.plan.closedBy?.name ?? null,
    writtenOffCents: view.status === "WAIVED" ? view.outstandingCents : 0,
    actualPayments: view.actualPayments,
  };
}

/** Payments waiting for verification, as counted by the queue, the sidebar and the overview. */
export const pendingVerificationWhere = {
  verificationStatus: "PENDING",
  amountReceivedCents: { gt: 0 },
  waived: false,
  plan: { consultant: { archived: false } },
} satisfies Prisma.InstalmentWhereInput;

/**
 * The sidebar badge (layout) and the overview page both show this count; cache() lets one
 * page render run the query once. Outside a render it simply runs the query.
 */
export const countPendingVerification = cache(() => prisma.instalment.count({ where: pendingVerificationWhere }));

export async function getOverview() {
  const today = todayISO();
  const month = today.slice(0, 7);
  const range = monthRange(month);
  // The overview page shows none of the proof / recorded-by / verified-by / closed-by
  // fields, so they are not loaded here.
  const [instalments, pendingVerification] = await Promise.all([
    prisma.instalment.findMany({
      where: { plan: { consultant: { archived: false }, status: { not: "CANCELLED" } } },
      include: { plan: { include: { consultant: true } } },
    }),
    // Same rows as the verification queue and the sidebar badge: instalments written off by
    // an early closure leave the queue, so they are not counted as waiting either.
    countPendingVerification(),
  ]);
  const rows = instalments.map((row) => toReportRow(row, today));
  // Same rows as the This month list: instalments written off by an early closure
  // (WAIVED) are no longer due, so they are left out of the count and the sums.
  const dueThisMonth = rows.filter(
    (row) => row.dueDate >= range.start && row.dueDate <= range.end && row.status !== "WAIVED",
  );
  const receivedThisMonth = rows.filter(
    (row) => row.dateReceived && row.dateReceived >= range.start && row.dateReceived <= range.end && row.amountReceivedCents > 0,
  );
  const missed = rows
    .filter((row) => row.status === "MISSED")
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  // One key per code in `currencies` (USD and CAD always, then any other code in use);
  // amounts in different currencies are never added together.
  const currencies = withBaseCurrencies([...dueThisMonth, ...receivedThisMonth, ...missed].map((row) => row.currency));
  const sumByCurrency = (list: ReportRow[], pick: (row: ReportRow) => number) => {
    const totals: Record<CurrencyCode, number> = Object.fromEntries(currencies.map((code) => [code, 0]));
    for (const row of list) totals[row.currency] += pick(row);
    return totals;
  };

  return {
    today,
    month,
    currencies,
    dueCount: dueThisMonth.length,
    missedCount: missed.length,
    pendingVerification,
    receivedThisMonth: sumByCurrency(receivedThisMonth, (row) => row.amountReceivedCents),
    outstandingMissed: sumByCurrency(missed, (row) => row.outstandingCents),
    dueThisMonth: sumByCurrency(dueThisMonth, (row) => row.amountDueCents),
    missed: missed.slice(0, 8),
  };
}

/**
 * A search box value for Prisma `contains`: trimmed, with LIKE wildcards escaped. Prisma passes
 * `%` and `_` through to Postgres, so "%" would otherwise match every name.
 */
export function searchTerm(value?: string) {
  const term = value?.trim();
  return term ? term.replace(/[\\%_]/g, "\\$&") : term;
}

/** One-word standing of a consultant for the list, from their plans (most urgent first). */
export type ConsultantStatus = "ARCHIVED" | "OVERDUE" | "ACTIVE" | "COMPLETED" | "CLOSED" | "NO_PLANS";

function consultantStatus(archived: boolean, planStatuses: string[], missedCount: number): ConsultantStatus {
  if (archived) return "ARCHIVED";
  if (missedCount > 0) return "OVERDUE";
  if (planStatuses.includes("ACTIVE")) return "ACTIVE";
  if (planStatuses.includes("COMPLETED")) return "COMPLETED";
  if (planStatuses.length) return "CLOSED"; // only closed-early or cancelled plans
  return "NO_PLANS";
}

/**
 * A currency filter on contract currency: any 3-letter code matches consultants (and their
 * plans) in exactly that currency; blank or malformed means no filter.
 */
function contractCurrencyFilter(code: string | undefined): CurrencyCode | undefined {
  return isCurrencyCode(code) ? code : undefined;
}

export async function listConsultants(filters: { q?: string; currency?: string; archived?: boolean }) {
  const q = searchTerm(filters.q);
  const consultants = await prisma.consultant.findMany({
    where: {
      archived: filters.archived ? undefined : false,
      currency: contractCurrencyFilter(filters.currency),
      OR: q
        ? [
            { name: { contains: q, mode: "insensitive" } },
          ]
        : undefined,
    },
    include: {
      plans: {
        include: { instalments: true },
      },
    },
    orderBy: { name: "asc" },
  });
  const today = todayISO();
  return consultants.map((consultant) => {
    const plans = consultant.plans.map((plan) => toPlanView(plan, today));
    const livePlans = plans.filter((plan) => plan.status !== "CANCELLED" && plan.status !== "CLOSED_EARLY");
    const keptPlans = plans.filter((plan) => plan.status !== "CANCELLED");
    const contracted = livePlans.reduce((sum, plan) => sum + plan.totalAmountCents, 0);
    const received = keptPlans.reduce((sum, plan) => sum + plan.receivedCents, 0);
    const missed = livePlans.reduce(
      (sum, plan) => sum + plan.instalments.filter((row) => row.status === "MISSED").length,
      0,
    );
    return {
      ...toConsultantView(consultant),
      planCount: livePlans.length,
      contractedCents: contracted,
      receivedCents: received,
      outstandingCents: livePlans.reduce((sum, plan) => sum + plan.outstandingCents, 0),
      missedCount: missed,
      status: consultantStatus(consultant.archived, plans.map((plan) => plan.status), missed),
    };
  });
}

// cache(): the consultant page's metadata and the page itself load the same consultant in
// one render; this runs that query once. Outside a render it simply runs the query.
export const getConsultant = cache(async function getConsultant(id: string) {
  const consultant = await prisma.consultant.findUnique({
    where: { id },
    include: {
      plans: {
        include: {
          instalments: { include: { ...proofInclude, ...actualPaymentsInclude } },
          closedBy: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!consultant) return null;
  const today = todayISO();
  const plans = consultant.plans.map((plan) => toPlanView(plan, today));
  const live = plans.filter((plan) => plan.status !== "CANCELLED" && plan.status !== "CLOSED_EARLY");
  const keptReceipts = plans.filter((plan) => plan.status !== "CANCELLED");
  return {
    ...toConsultantView(consultant),
    plans,
    contractedCents: live.reduce((sum, plan) => sum + plan.totalAmountCents, 0),
    receivedCents: keptReceipts.reduce((sum, plan) => sum + plan.receivedCents, 0),
    outstandingCents: live.reduce((sum, plan) => sum + plan.outstandingCents, 0),
  };
});

export async function getPlan(id: string) {
  const plan = await prisma.paymentPlan.findUnique({
    where: { id },
    include: { instalments: { include: proofInclude }, consultant: true },
  });
  if (!plan) return null;
  return {
    plan: toPlanView(plan),
    consultant: toConsultantView(plan.consultant),
  };
}

/** The instalments the month page lists: due in the month, not waived, live plan and consultant. */
function monthInstalmentWhere(month: string): Prisma.InstalmentWhereInput {
  const { start, end } = monthRange(month);
  return {
    dueDate: { gte: parseDateOnly(start), lte: parseDateOnly(end) },
    waived: false,
    // A cancelled plan doesn't count anywhere money is totalled (same rule as the overview,
    // consultant totals and reports); it stays visible on the consultant page only.
    plan: { status: { not: "CANCELLED" }, consultant: { archived: false } },
  };
}

export async function listMonthInstalments(month: string) {
  const today = todayISO();
  const rows = await prisma.instalment.findMany({
    where: monthInstalmentWhere(month),
    include: { ...instalmentInclude, ...actualPaymentsInclude },
    orderBy: [{ dueDate: "asc" }, { plan: { consultant: { name: "asc" } } }],
  });
  return rows.map((row) => {
    const view = toInstalmentView(row, today);
    return {
      ...toReportRow(row, today),
      planStatus: row.plan.status,
      proofs: view.proofs,
      // actualPayments (from toReportRow) are reference only: not part of any amount or total.
    };
  });
}

/**
 * Account-wise totals of the reference-only actual payment entries on the month page's
 * instalments (same scope as listMonthInstalments). One row per (account, currency); amounts
 * are never summed across currencies. Reference only: never feeds any other amount, total,
 * status, report or verification.
 */
export async function actualPaymentTotalsForMonth(month: string): Promise<AccountTotal[]> {
  const groups = await prisma.actualPayment.groupBy({
    by: ["method", "currency"],
    where: { instalment: monthInstalmentWhere(month) },
    _sum: { amount: true },
    _count: { _all: true },
  });
  return sortAccountTotals(
    groups.map((group) => ({
      account: group.method,
      currency: group.currency,
      // Decimal(15,2) summed in Postgres; toFixed(2) on the exact Decimal, no floats.
      amount: group._sum.amount ? group._sum.amount.toFixed(2) : "0.00",
      entries: group._count._all,
    })),
  );
}

export type ReportFilters = {
  view: "received" | "missed" | "all" | "closed";
  from?: string;
  to?: string;
  basis: "received" | "due";
  status?: InstalmentStatus | "";
  /** A 3-letter currency code: only rows in exactly that contract currency (see contractCurrencyFilter). */
  currency?: string;
  q?: string;
};

export type ReportBucket = {
  dueCents: number;
  receivedCents: number;
  confirmedCents: number;
  unverifiedCents: number;
  outstandingCents: number;
  writtenOffCents: number;
  count: number;
};

/** Report totals per currency code: never summed across codes. */
export type ReportTotals = Record<CurrencyCode, ReportBucket>;

function emptyTotals(): ReportBucket {
  return {
    dueCents: 0,
    receivedCents: 0,
    confirmedCents: 0,
    unverifiedCents: 0,
    outstandingCents: 0,
    writtenOffCents: 0,
    count: 0,
  };
}

export async function runReport(filters: ReportFilters) {
  const today = todayISO();
  const q = searchTerm(filters.q);
  const where: Prisma.InstalmentWhereInput = {
    plan: {
      // A cancelled plan doesn't count in any report (received, missed, all instalments, CSV),
      // matching the overview, This month and consultant totals.
      status: filters.view === "closed" ? "CLOSED_EARLY" : { not: "CANCELLED" },
      consultant: {
        archived: false,
        currency: contractCurrencyFilter(filters.currency),
        OR: q
          ? [
              { name: { contains: q, mode: "insensitive" } },
            ]
          : undefined,
      },
    },
  };

  if (filters.view === "missed") {
    where.dueDate = {
      lt: parseDateOnly(today),
      gte: filters.from ? parseDateOnly(filters.from) : undefined,
      lte: filters.to ? parseDateOnly(filters.to) : undefined,
    };
  } else if (filters.basis === "due" && (filters.from || filters.to)) {
    where.dueDate = {
      gte: filters.from ? parseDateOnly(filters.from) : undefined,
      lte: filters.to ? parseDateOnly(filters.to) : undefined,
    };
  } else if (filters.basis === "received" && (filters.from || filters.to)) {
    where.dateReceived = {
      gte: filters.from ? parseDateOnly(filters.from) : undefined,
      lte: filters.to ? parseDateOnly(filters.to) : undefined,
    };
  }

  if (filters.view === "received") {
    where.amountReceivedCents = { gt: 0 };
    where.dateReceived = { ...(where.dateReceived as Prisma.DateTimeNullableFilter | undefined), not: null };
  }
  if (filters.view === "all" && filters.basis === "received" && !filters.from && !filters.to) {
    where.amountReceivedCents = { gt: 0 };
  }

  const instalments = await prisma.instalment.findMany({
    where,
    // Entries are shown on each row (and in the CSV) only; the totals below never read them.
    include: { ...instalmentInclude, ...actualPaymentsInclude },
    orderBy: [{ dueDate: "asc" }],
  });

  let rows = instalments.map((row) => toReportRow(row, today));
  if (filters.view === "missed") {
    rows = rows.filter((row) => row.status === "MISSED");
  }
  if (filters.status) {
    rows = rows.filter((row) => row.status === filters.status);
  }

  rows.sort((a, b) => {
    const left = filters.basis === "received" ? a.dateReceived || a.dueDate : a.dueDate;
    const right = filters.basis === "received" ? b.dateReceived || b.dueDate : b.dueDate;
    return left.localeCompare(right) || a.consultantName.localeCompare(b.consultantName);
  });

  // USD and CAD always (zero when no rows), plus a bucket for every other code in the rows,
  // in withBaseCurrencies order (object key order is that order).
  const totals: ReportTotals = Object.fromEntries(
    withBaseCurrencies(rows.map((row) => row.currency)).map((code) => [code, emptyTotals()]),
  );
  for (const row of rows) {
    const bucket = totals[row.currency];
    bucket.dueCents += row.amountDueCents;
    bucket.receivedCents += row.amountReceivedCents;
    bucket.outstandingCents += row.outstandingCents;
    bucket.count += 1;
    if (row.verificationStatus === "CONFIRMED") bucket.confirmedCents += row.amountReceivedCents;
    if (row.verificationStatus === "PENDING" || row.verificationStatus === "REJECTED") {
      bucket.unverifiedCents += row.amountReceivedCents;
    }
    bucket.writtenOffCents += row.writtenOffCents;
  }

  return { rows, totals, today, generatedAt: new Date().toISOString() };
}

/** Currency codes of report totals in display order: USD, CAD, then the rest alphabetically. */
export function reportTotalCurrencies(totals: ReportTotals): CurrencyCode[] {
  return withBaseCurrencies(Object.keys(totals));
}

export function reportToCsv(rows: ReportRow[], totals: ReportTotals) {
  const headers = [
    "Consultant",
    "Phone",
    "Email",
    "Currency",
    "Plan",
    "Instalment",
    "Due date",
    "Amount due",
    "Amount received",
    "Outstanding",
    "Date received",
    "Account",
    "Reference",
    "Status",
    "Notes",
    "Verification",
    "Recorded by",
    "Verified by",
    "Verified at",
    "Rejection reason",
    "Proof count",
    "Proof links",
    "Closure status",
    "Closure reason",
    "Closure date",
    "Closed by",
    "Written-off amount",
    // Appended last so every earlier column keeps its position. Display only, never totalled.
    "Actual payments",
  ];
  const lines = [headers.map(csvCell).join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.consultantName,
        row.phone ?? "",
        row.email ?? "",
        row.currency,
        row.planLabel,
        String(row.sequence),
        row.dueDate,
        (row.amountDueCents / 100).toFixed(2),
        (row.amountReceivedCents / 100).toFixed(2),
        (row.outstandingCents / 100).toFixed(2),
        row.dateReceived ?? "",
        row.method ?? "",
        row.reference ?? "",
        row.status,
        row.notes ?? "",
        row.verificationStatus,
        row.recordedByName ?? "",
        row.verifiedByName ?? "",
        row.verifiedAt ?? "",
        row.rejectionReason ?? "",
        String(row.proofCount),
        row.proofLinks,
        row.closureStatus,
        row.closureReason ?? "",
        row.closureDate ?? "",
        row.closedByName ?? "",
        (row.writtenOffCents / 100).toFixed(2),
        actualPaymentsText(row.actualPayments),
      ]
        .map(csvCell)
        .join(","),
    );
  }
  lines.push("");
  // One TOTAL line per currency (USD, CAD first, then any other code alphabetically).
  for (const currency of reportTotalCurrencies(totals)) {
    const bucket = totals[currency] ?? emptyTotals();
    lines.push(
      [
        `TOTAL ${currency}`,
        "",
        "",
        currency,
        `${bucket.count} instalments`,
        "",
        "",
        (bucket.dueCents / 100).toFixed(2),
        (bucket.receivedCents / 100).toFixed(2),
        (bucket.outstandingCents / 100).toFixed(2),
        "",
        "",
        "",
        "",
        "Each currency is totaled separately",
        `confirmed ${(bucket.confirmedCents / 100).toFixed(2)}`,
        "",
        `unverified ${(bucket.unverifiedCents / 100).toFixed(2)}`,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        (bucket.writtenOffCents / 100).toFixed(2),
        "",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `\uFEFF${lines.join("\r\n")}`;
}

export function csvCell(value: string) {
  // Spreadsheet formula injection: Excel/Sheets run a cell that starts with = + - @ (or a
  // tab/CR before one) as a formula. Free text (names, notes, references) is user input, so
  // prefix a quote to keep it text. Numbers and phone numbers ("-12.50", "+1 (416) 555-0100")
  // cannot hold a formula call and are left alone.
  if (/^[=+\-@\t\r]/.test(value) && !/^[+-]?[\d\s().+-]*$/.test(value)) value = `'${value}`;
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export async function listVerificationQueue(filters: { status?: string; currency?: string; q?: string }) {
  const today = todayISO();
  const status =
    filters.status === "CONFIRMED" || filters.status === "REJECTED" || filters.status === "ALL"
      ? filters.status
      : "PENDING";
  const q = searchTerm(filters.q);
  const [rows, grouped] = await Promise.all([
    prisma.instalment.findMany({
      where: {
        amountReceivedCents: { gt: 0 },
        waived: false,
        verificationStatus: status === "ALL" ? { in: ["PENDING", "CONFIRMED", "REJECTED"] } : status,
        plan: {
          consultant: {
            archived: false,
            currency: contractCurrencyFilter(filters.currency),
            OR: q
              ? [
                  { name: { contains: q, mode: "insensitive" } },
                ]
              : undefined,
          },
        },
      },
      // Entries are shown for reference only; verification never reads them.
      include: { ...instalmentInclude, ...actualPaymentsInclude },
      orderBy: [{ recordedAt: "desc" }, { dueDate: "asc" }],
      take: 200,
    }),
    prisma.instalment.groupBy({
      by: ["verificationStatus"],
      where: { amountReceivedCents: { gt: 0 }, waived: false, plan: { consultant: { archived: false } } },
      _count: { _all: true },
    }),
  ]);
  const counts = { PENDING: 0, CONFIRMED: 0, REJECTED: 0, NONE: 0 };
  for (const group of grouped) counts[group.verificationStatus] = group._count._all;
  return {
    counts,
    rows: rows.map((row) => {
      const report = toReportRow(row, today);
      const view = toInstalmentView(row, today);
      return { ...report, proofs: view.proofs, recordedById: view.recordedById };
    }),
  };
}

export async function listAudit(q?: string) {
  const term = searchTerm(q);
  return prisma.auditLog.findMany({
    where: term
      ? {
          OR: [
            { summary: { contains: term, mode: "insensitive" } },
            { actorName: { contains: term, mode: "insensitive" } },
            { actorEmail: { contains: term, mode: "insensitive" } },
            { entityType: { contains: term, mode: "insensitive" } },
          ],
        }
      : undefined,
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}

export { formatDateOnly };
