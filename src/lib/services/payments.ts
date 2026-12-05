import { prisma } from "@/lib/prisma";
import { assertCan } from "@/lib/permissions";
import type { SessionUser } from "@/lib/session";
import { paymentSchema } from "@/lib/validators";
import { writeAudit } from "@/lib/audit";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { formatDateOnly, isDateOnly, parseDateOnly, todayISO } from "@/lib/dates";
import { dollarsToCents, formatMoney } from "@/lib/money";
import { afterWrite } from "@/lib/google/sync";
import { toInstalmentView } from "@/lib/serialize";
import { refreshPlanStatus } from "@/lib/services/plans";
import { resolvePaymentMethod } from "@/lib/services/payment-methods";

function paymentSnapshot(row: {
  amountReceivedCents: number;
  dateReceived: Date | null;
  method: string | null;
  reference: string | null;
  notes: string | null;
  verificationStatus?: string;
}) {
  return {
    amountReceivedCents: row.amountReceivedCents,
    dateReceived: row.dateReceived ? formatDateOnly(row.dateReceived) : null,
    method: row.method,
    reference: row.reference,
    notes: row.notes,
    verificationStatus: row.verificationStatus ?? "NONE",
  };
}

type PaymentInput = ReturnType<typeof paymentSchema.parse>;

type PaymentTarget = {
  amountDueCents: number;
  amountReceivedCents: number;
  dateReceived: Date | null;
  method: string | null;
  reference: string | null;
  notes: string | null;
  plan: { status: string; consultant: { archived: boolean } };
};

/**
 * Checks a payment save against the instalment and works out the values it would store,
 * without writing anything: the plan and consultant must be open, the amount in range, a date
 * given for any amount above zero, and the account blank, unchanged or in the Accounts list.
 * Throws the same ValidationError recordPayment would.
 */
export async function resolvePaymentInput(instalment: PaymentTarget, data: PaymentInput) {
  if (instalment.plan.status === "CANCELLED") {
    throw new ValidationError("This plan is cancelled. Reopen it before recording a payment.");
  }
  if (instalment.plan.status === "CLOSED_EARLY") {
    throw new ValidationError("This plan was closed early. An admin has to reopen it before recording another payment.");
  }
  if (instalment.plan.consultant.archived) {
    throw new ValidationError("This consultant is archived.");
  }

  let amount = instalment.amountReceivedCents;
  if (data.markPaid) {
    amount = instalment.amountDueCents;
  } else if (typeof data.amountReceivedCents === "number") {
    amount = data.amountReceivedCents;
  } else if (typeof data.amountReceived === "string") {
    amount = dollarsToCents(data.amountReceived);
  }

  if (amount < 0) throw new ValidationError("Amount received cannot be negative");
  if (amount > 2_000_000_000) throw new ValidationError("That amount is too large");

  let dateReceived = data.dateReceived === undefined
    ? instalment.dateReceived
      ? formatDateOnly(instalment.dateReceived)
      : null
    : data.dateReceived;

  if (data.markPaid && !dateReceived) {
    dateReceived = todayISO();
  }
  if (amount > 0 && !dateReceived) {
    throw new ValidationError("Enter the date the payment was received");
  }
  if (dateReceived && !isDateOnly(dateReceived)) {
    throw new ValidationError("Enter a valid date received");
  }

  // Blank, the account already stored on this payment (even if since turned off, renamed or
  // deleted), or an active account from the Accounts list (stored with its canonical spelling).
  const method =
    data.method === undefined ? instalment.method : await resolvePaymentMethod(data.method, instalment.method);
  const reference = data.reference === undefined ? instalment.reference : data.reference?.trim() || null;
  const notes = data.notes === undefined ? instalment.notes : data.notes?.trim() || null;

  return { amount, dateReceived, method, reference, notes };
}

export async function recordPayment(actor: SessionUser, instalmentId: string, input: unknown) {
  assertCan(actor, "payment:record");
  const data = paymentSchema.parse(input);
  const instalment = await prisma.instalment.findUnique({
    where: { id: instalmentId },
    include: { plan: { include: { consultant: true } } },
  });
  if (!instalment) throw new NotFoundError("Instalment not found");
  const { amount, dateReceived, method, reference, notes } = await resolvePaymentInput(instalment, data);

  const before = paymentSnapshot(instalment);
  const nextDate = dateReceived;
  const changed =
    amount !== instalment.amountReceivedCents ||
    nextDate !== before.dateReceived ||
    method !== instalment.method ||
    reference !== instalment.reference ||
    notes !== instalment.notes;

  const clearing = amount === 0 && !nextDate;
  const wasReviewed = instalment.verificationStatus === "CONFIRMED" || instalment.verificationStatus === "REJECTED";
  const verificationStatus = clearing ? "NONE" : amount > 0 && (changed || instalment.verificationStatus === "NONE") ? "PENDING" : instalment.verificationStatus;
  const resetReview = clearing || (changed && wasReviewed) || (changed && verificationStatus === "PENDING");

  const currency = instalment.plan.currency;
  const consultant = instalment.plan.consultant.name;
  const sentBack = wasReviewed && verificationStatus === "PENDING";
  const updated = await prisma.$transaction(async (tx) => {
    const updated = await tx.instalment.update({
      where: { id: instalmentId },
      data: {
        amountReceivedCents: amount,
        dateReceived: nextDate ? parseDateOnly(nextDate) : null,
        method,
        reference,
        notes,
        updatedById: actor.id,
        verificationStatus,
        recordedById: clearing ? null : amount > 0 && changed ? actor.id : instalment.recordedById,
        recordedAt: clearing ? null : amount > 0 && changed ? new Date() : instalment.recordedAt,
        verifiedById: resetReview ? null : instalment.verifiedById,
        verifiedAt: resetReview ? null : instalment.verifiedAt,
        rejectionReason: resetReview ? null : instalment.rejectionReason,
      },
      include: { proofs: true, recordedBy: { select: { id: true, name: true } }, verifiedBy: { select: { id: true, name: true } } },
    });
    await refreshPlanStatus(instalment.planId, tx);
    await writeAudit(
      {
        actor,
        action: "UPDATE",
        entityType: "Payment",
        entityId: instalmentId,
        summary: sentBack
          ? `Edited a ${instalment.verificationStatus === "CONFIRMED" ? "confirmed" : "rejected"} payment for ${consultant}, instalment ${instalment.sequence}. It is pending verification again. Received ${formatMoney(amount, currency)}.`
          : `Updated instalment ${instalment.sequence} for ${consultant}: received ${formatMoney(amount, currency)}${dateReceived ? ` on ${dateReceived}` : ""} (was ${formatMoney(before.amountReceivedCents, currency)})`,
        before,
        after: paymentSnapshot(updated),
      },
      tx,
    );
    return updated;
  });
  await afterWrite();
  return toInstalmentView(updated);
}
