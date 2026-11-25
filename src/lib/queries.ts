import type { Currency, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDateOnly, monthRange, parseDateOnly, todayISO } from "@/lib/dates";
import { CLOSURE_REASON_LABELS } from "@/lib/closure";
import { deriveInstalmentStatus, type InstalmentStatus } from "@/lib/instalment-status";
import { outstandingCents } from "@/lib/money";
import { toConsultantView, toInstalmentView, toPlanView, type InstalmentView } from "@/lib/serialize";

const proofInclude = {
  proofs: { orderBy: { createdAt: "asc" as const } },
  recordedBy: { select: { id: true, name: true } },
  verifiedBy: { select: { id: true, name: true } },
};

const instalmentInclude = {
  plan: { include: { consultant: true, closedBy: { select: { name: true } } } },
  ...proofInclude,
} satisfies Prisma.InstalmentInclude;

export type ReportRow = {
  instalmentId: string;
  consultantId: string;
  consultantName: string;
  phone: string;
  email: string;
  currency: Currency;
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
};

function toReportRow(
  row: Prisma.InstalmentGetPayload<{ include: typeof instalmentInclude }>,
  today: string,
): ReportRow {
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
  };
}

export async function getOverview() {
  const today = todayISO();
  const month = today.slice(0, 7);
  const range = monthRange(month);
  const instalments = await prisma.instalment.findMany({
    where: { plan: { consultant: { archived: false }, status: { not: "CANCELLED" } } },
    include: instalmentInclude,
  });
  const rows = instalments.map((row) => toReportRow(row, today));
  const dueThisMonth = rows.filter((row) => row.dueDate >= range.start && row.dueDate <= range.end);
  const receivedThisMonth = rows.filter(
    (row) => row.dateReceived && row.dateReceived >= range.start && row.dateReceived <= range.end && row.amountReceivedCents > 0,
  );
  const missed = rows
    .filter((row) => row.status === "MISSED")
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const pendingVerification = rows.filter((row) => row.verificationStatus === "PENDING").length;

  const sumByCurrency = (list: ReportRow[], pick: (row: ReportRow) => number) => {
    const totals = { USD: 0, CAD: 0 };
    for (const row of list) totals[row.currency] += pick(row);
    return totals;
  };

  return {
    today,
    month,
    dueCount: dueThisMonth.length,
    missedCount: missed.length,
    pendingVerification,
    receivedThisMonth: sumByCurrency(receivedThisMonth, (row) => row.amountReceivedCents),
    outstandingMissed: sumByCurrency(missed, (row) => row.outstandingCents),
    dueThisMonth: sumByCurrency(dueThisMonth, (row) => row.amountDueCents),
    missed: missed.slice(0, 8),
  };
}

export async function listConsultants(filters: { q?: string; currency?: Currency | ""; archived?: boolean }) {
  const q = filters.q?.trim();
  const consultants = await prisma.consultant.findMany({
    where: {
      archived: filters.archived ? undefined : false,
      currency: filters.currency ? filters.currency : undefined,
      OR: q
        ? [
            { name: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { phone: { contains: q, mode: "insensitive" } },
          ]
        : undefined,
    },
    include: {
      plans: {
        include: { instalments: { include: proofInclude } },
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
    };
  });
}

export async function getConsultant(id: string) {
  const consultant = await prisma.consultant.findUnique({
    where: { id },
    include: {
      plans: {
        include: { instalments: { include: proofInclude }, closedBy: { select: { name: true } } },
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
}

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

export async function listMonthInstalments(month: string) {
  const { start, end } = monthRange(month);
  const today = todayISO();
  const rows = await prisma.instalment.findMany({
    where: {
      dueDate: { gte: parseDateOnly(start), lte: parseDateOnly(end) },
      waived: false,
      plan: { consultant: { archived: false } },
    },
    include: instalmentInclude,
    orderBy: [{ dueDate: "asc" }, { plan: { consultant: { name: "asc" } } }],
  });
  return rows.map((row) => {
    const view = toInstalmentView(row, today);
    return {
      ...toReportRow(row, today),
      planStatus: row.plan.status,
      proofs: view.proofs,
    };
  });
}

export type ReportFilters = {
  view: "received" | "missed" | "all" | "closed";
  from?: string;
  to?: string;
  basis: "received" | "due";
  status?: InstalmentStatus | "";
  currency?: Currency | "";
  q?: string;
};

function emptyTotals() {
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
  const q = filters.q?.trim();
  const where: Prisma.InstalmentWhereInput = {
    plan: {
      status: filters.view === "closed" ? "CLOSED_EARLY" : undefined,
      consultant: {
        archived: false,
        currency: filters.currency ? filters.currency : undefined,
        OR: q
          ? [
              { name: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
            ]
          : undefined,
      },
    },
  };

  if (filters.view === "missed") {
    where.dueDate = { lt: parseDateOnly(today) };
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

  const instalments = await prisma.instalment.findMany({
    where,
    include: instalmentInclude,
    orderBy: [{ dueDate: "asc" }],
  });

  let rows = instalments.map((row) => toReportRow(row, today));
  if (filters.view === "received") {
    rows = rows.filter((row) => row.amountReceivedCents > 0 && row.dateReceived);
  }
  if (filters.view === "missed") {
    rows = rows.filter((row) => row.status === "MISSED");
    if (filters.from) rows = rows.filter((row) => row.dueDate >= filters.from!);
    if (filters.to) rows = rows.filter((row) => row.dueDate <= filters.to!);
  }
  if (filters.status) {
    rows = rows.filter((row) => row.status === filters.status);
  }
  if (filters.view === "all" && filters.basis === "received" && !filters.from && !filters.to) {
    rows = rows.filter((row) => row.amountReceivedCents > 0);
  }

  rows.sort((a, b) => {
    const left = filters.basis === "received" ? a.dateReceived || a.dueDate : a.dueDate;
    const right = filters.basis === "received" ? b.dateReceived || b.dueDate : b.dueDate;
    return left.localeCompare(right) || a.consultantName.localeCompare(b.consultantName);
  });

  const totals = {
    USD: emptyTotals(),
    CAD: emptyTotals(),
  };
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

export function reportToCsv(rows: ReportRow[], totals: Awaited<ReturnType<typeof runReport>>["totals"]) {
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
    "Method",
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
  ];
  const lines = [headers.map(csvCell).join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.consultantName,
        row.phone,
        row.email,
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
      ]
        .map(csvCell)
        .join(","),
    );
  }
  lines.push("");
  for (const currency of ["USD", "CAD"] as const) {
    const bucket = totals[currency];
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
        "USD and CAD are totaled separately",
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
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `\uFEFF${lines.join("\r\n")}`;
}

function csvCell(value: string) {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export async function listVerificationQueue(filters: { status?: string; currency?: Currency | ""; q?: string }) {
  const today = todayISO();
  const status =
    filters.status === "CONFIRMED" || filters.status === "REJECTED" || filters.status === "ALL"
      ? filters.status
      : "PENDING";
  const q = filters.q?.trim();
  const rows = await prisma.instalment.findMany({
    where: {
      amountReceivedCents: { gt: 0 },
      waived: false,
      verificationStatus: status === "ALL" ? { in: ["PENDING", "CONFIRMED", "REJECTED"] } : status,
      plan: {
        consultant: {
          archived: false,
          currency: filters.currency ? filters.currency : undefined,
          OR: q
            ? [
                { name: { contains: q, mode: "insensitive" } },
                { email: { contains: q, mode: "insensitive" } },
                { phone: { contains: q, mode: "insensitive" } },
              ]
            : undefined,
        },
      },
    },
    include: instalmentInclude,
    orderBy: [{ recordedAt: "desc" }, { dueDate: "asc" }],
    take: 200,
  });
  const grouped = await prisma.instalment.groupBy({
    by: ["verificationStatus"],
    where: { amountReceivedCents: { gt: 0 }, waived: false, plan: { consultant: { archived: false } } },
    _count: { _all: true },
  });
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
  const term = q?.trim();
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
