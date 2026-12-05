import { prisma } from "@/lib/prisma";
import { assertCan } from "@/lib/permissions";
import type { SessionUser } from "@/lib/session-user";
import { actualPaymentsSchema, paymentFormSchema } from "@/lib/validators";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { recordPayment, resolvePaymentInput } from "@/lib/services/payments";
import { saveActualPayments, type ActualPaymentView } from "@/lib/services/actual-payments";

// The payment form's saves, as the API routes make them. A received amount and the actual
// payment entries go together: a payment with a received amount above zero needs at least one
// entry, and entries need a received amount above zero. Only the presence of each is checked;
// amounts are never compared or converted between the two. recordPayment and
// saveActualPayments themselves do not enforce this (internal callers and imports record
// payments on their own), so it lives here, in front of them.

export const ACTUAL_PAYMENT_REQUIRED_MESSAGE = "Add at least one actual payment for the received amount.";
export const RECEIVED_AMOUNT_REQUIRED_MESSAGE = "Enter a received amount above zero before adding actual payments.";

/** Refuses a received amount without entries, or entries without a received amount. */
function assertAmountAndEntriesAgree(receivedCents: number, entryCount: number) {
  if (receivedCents > 0 && entryCount === 0) throw new ValidationError(ACTUAL_PAYMENT_REQUIRED_MESSAGE);
  if (receivedCents <= 0 && entryCount > 0) throw new ValidationError(RECEIVED_AMOUNT_REQUIRED_MESSAGE);
}

/**
 * Saves the payment form: the payment fields (as recordPayment takes them) and, when
 * `actualPayments` is given, the instalment's whole list of entries (as saveActualPayments
 * takes them). Everything is checked before anything is written: the payment fields exactly
 * as recordPayment checks them, then the amount/entries rule on the resulting received amount
 * (the amount due when marking paid, else the amount given, else the stored one) and the
 * resulting number of entries (the list given, else the stored entries). The entries are saved
 * first, since saving them checks accounts, currencies and the plan before writing anything,
 * then the payment. Each writes its own audit rows. Returns the saved instalment, plus the
 * saved entries as `actualPayments` when entries were given.
 */
export async function savePaymentForm(actor: SessionUser, instalmentId: string, input: unknown) {
  assertCan(actor, "payment:record");
  const { actualPayments, ...payment } = paymentFormSchema.parse(input);
  const instalment = await prisma.instalment.findUnique({
    where: { id: instalmentId },
    include: { plan: { include: { consultant: true } }, _count: { select: { actualPayments: true } } },
  });
  if (!instalment) throw new NotFoundError("Instalment not found");

  const { amount } = await resolvePaymentInput(instalment, payment);
  assertAmountAndEntriesAgree(amount, actualPayments ? actualPayments.length : instalment._count.actualPayments);

  if (!actualPayments) return recordPayment(actor, instalmentId, payment);
  const entries = await saveActualPayments(actor, instalmentId, { entries: actualPayments });
  const saved = await recordPayment(actor, instalmentId, payment);
  return { ...saved, actualPayments: entries };
}

/**
 * Saves only the actual payment entries (the whole list, as saveActualPayments takes it),
 * checked against the stored received amount: entries need an amount above zero, and an
 * amount above zero cannot be left without entries. Returns the saved list in order.
 */
export async function saveActualPaymentsForm(
  actor: SessionUser,
  instalmentId: string,
  input: unknown,
): Promise<ActualPaymentView[]> {
  assertCan(actor, "payment:record");
  const data = actualPaymentsSchema.parse(input);
  const instalment = await prisma.instalment.findUnique({
    where: { id: instalmentId },
    select: { amountReceivedCents: true },
  });
  if (!instalment) throw new NotFoundError("Instalment not found");
  assertAmountAndEntriesAgree(instalment.amountReceivedCents, data.entries.length);
  return saveActualPayments(actor, instalmentId, data);
}
