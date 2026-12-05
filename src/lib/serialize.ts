import type {
  ActualPayment,
  ClosureReason,
  Consultant,
  Instalment,
  PaymentPlan,
  PaymentProof,
  PlanStatus,
  VerificationStatus,
} from "@prisma/client";
import { formatDateOnly, todayISO } from "@/lib/dates";
import { deriveInstalmentStatus, type InstalmentStatus } from "@/lib/instalment-status";
import { outstandingCents } from "@/lib/money";
import type { CurrencyCode } from "@/lib/currency-order";

export type ProofView = {
  id: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  driveUrl: string | null;
  uploadedById: string;
};

/**
 * What was actually paid for an instalment, as reference information only. Never used in
 * any amount, total, status or verification; reports, the CSV export and the Google Sheets
 * mirror only display the entries.
 */
export type ActualPaymentView = {
  id: string;
  /**
   * Payment method name as entered, e.g. "MIG USA" (may be a method that has since been
   * turned off, renamed or deleted). Null only on entries saved before entries had their own
   * method whose payment had no method either.
   */
  method: string | null;
  /** Currency code as entered, e.g. "INR" (may be a currency that has since been turned off). */
  currency: string;
  /** Fixed two decimals, no grouping, e.g. "50000.00". */
  amount: string;
};

type ActualPaymentRow = Pick<ActualPayment, "id" | "method" | "currency" | "amount">;

export function toActualPaymentView(row: ActualPaymentRow): ActualPaymentView {
  return { id: row.id, method: row.method, currency: row.currency, amount: row.amount.toFixed(2) };
}

/**
 * The entries as one export cell (CSV and Google Sheets): "MIG USA USD 1000.00; INR 500.00".
 * The method is left out when an entry has none. Display only; nothing adds these up.
 */
export function actualPaymentsText(entries: Pick<ActualPaymentView, "method" | "currency" | "amount">[]): string {
  return entries
    .map((entry) => [entry.method, entry.currency, entry.amount].filter(Boolean).join(" "))
    .join("; ");
}

export type InstalmentView = {
  id: string;
  planId: string;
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
  verificationStatus: VerificationStatus;
  recordedById: string | null;
  recordedByName: string | null;
  recordedAt: string | null;
  verifiedById: string | null;
  verifiedByName: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  proofs: ProofView[];
  /**
   * Reference-only actual payment entries, in display order. Filled only where the query
   * loads them (the month list, the consultant page, reports and the verification queue);
   * empty everywhere else, e.g. in the response of a payment save.
   */
  actualPayments: ActualPaymentView[];
};

type InstalmentRelations = Instalment & {
  proofs?: Pick<PaymentProof, "id" | "originalName" | "contentType" | "sizeBytes" | "driveUrl" | "uploadedById">[];
  actualPayments?: ActualPaymentRow[];
  recordedBy?: { id: string; name: string } | null;
  verifiedBy?: { id: string; name: string } | null;
};

export function toInstalmentView(row: InstalmentRelations, today = todayISO()): InstalmentView {
  const dueDate = formatDateOnly(row.dueDate);
  const status = deriveInstalmentStatus({
    dueDate,
    amountDueCents: row.amountDueCents,
    amountReceivedCents: row.amountReceivedCents,
    today,
    waived: row.waived,
  });
  return {
    id: row.id,
    planId: row.planId,
    sequence: row.sequence,
    dueDate,
    amountDueCents: row.amountDueCents,
    amountReceivedCents: row.amountReceivedCents,
    outstandingCents: outstandingCents(row.amountDueCents, row.amountReceivedCents),
    dateReceived: row.dateReceived ? formatDateOnly(row.dateReceived) : null,
    method: row.method,
    reference: row.reference,
    notes: row.notes,
    status,
    verificationStatus: row.verificationStatus,
    recordedById: row.recordedById,
    recordedByName: row.recordedBy?.name ?? null,
    recordedAt: row.recordedAt ? row.recordedAt.toISOString() : null,
    verifiedById: row.verifiedById,
    verifiedByName: row.verifiedBy?.name ?? null,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    rejectionReason: row.rejectionReason,
    proofs: (row.proofs ?? []).map((proof) => ({
      id: proof.id,
      originalName: proof.originalName,
      contentType: proof.contentType,
      sizeBytes: proof.sizeBytes,
      driveUrl: proof.driveUrl,
      uploadedById: proof.uploadedById,
    })),
    actualPayments: (row.actualPayments ?? []).map(toActualPaymentView),
  };
}

export type PlanView = {
  id: string;
  consultantId: string;
  label: string;
  /** 3-letter code from the Currencies list (the consultant's currency when the plan was made). */
  currency: CurrencyCode;
  totalAmountCents: number;
  receivedCents: number;
  outstandingCents: number;
  firstPaymentDate: string;
  status: PlanStatus;
  notes: string | null;
  closureReason: ClosureReason | null;
  closureNotes: string | null;
  closureDate: string | null;
  closedByName: string | null;
  closedAt: string | null;
  confirmedCents: number;
  writtenOffCents: number;
  instalments: InstalmentView[];
};

export function toPlanView(
  plan: PaymentPlan & { instalments: InstalmentRelations[]; closedBy?: { name: string } | null },
  today = todayISO(),
): PlanView {
  const instalments = [...plan.instalments]
    .sort((a, b) => a.sequence - b.sequence)
    .map((row) => toInstalmentView(row, today));
  const receivedCents = instalments.reduce((sum, row) => sum + row.amountReceivedCents, 0);
  const confirmedCents = instalments.reduce(
    (sum, row) => sum + (row.verificationStatus === "CONFIRMED" ? row.amountReceivedCents : 0),
    0,
  );
  const writtenOffCents = instalments.reduce(
    (sum, row) => sum + (row.status === "WAIVED" ? row.outstandingCents : 0),
    0,
  );
  return {
    id: plan.id,
    consultantId: plan.consultantId,
    label: plan.label,
    currency: plan.currency,
    totalAmountCents: plan.totalAmountCents,
    receivedCents,
    outstandingCents: outstandingCents(plan.totalAmountCents, receivedCents),
    firstPaymentDate: formatDateOnly(plan.firstPaymentDate),
    status: plan.status,
    notes: plan.notes,
    closureReason: plan.closureReason,
    closureNotes: plan.closureNotes,
    closureDate: plan.closureDate ? formatDateOnly(plan.closureDate) : null,
    closedByName: plan.closedBy?.name ?? null,
    closedAt: plan.closedAt ? plan.closedAt.toISOString() : null,
    confirmedCents,
    writtenOffCents,
    instalments,
  };
}

export function toConsultantView(consultant: Consultant) {
  return {
    id: consultant.id,
    name: consultant.name,
    currency: consultant.currency,
    notes: consultant.notes,
    archived: consultant.archived,
    createdAt: consultant.createdAt.toISOString(),
    updatedAt: consultant.updatedAt.toISOString(),
  };
}
