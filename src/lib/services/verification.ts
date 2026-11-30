import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { assertCan, canConfirmOwnPayments } from "@/lib/permissions";
import type { SessionUser } from "@/lib/session";
import { writeAudit } from "@/lib/audit";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { formatMoney } from "@/lib/money";
import { afterWrite } from "@/lib/google/sync";
import { toInstalmentView } from "@/lib/serialize";

const decisionSchema = z.object({
  decision: z.enum(["confirm", "reject"]),
  reason: z.string().trim().max(500).optional().or(z.literal("")),
});

export function assertCanConfirmPayment(actor: SessionUser, recordedById: string | null) {
  assertCan(actor, "payment:verify");
  if (!recordedById || actor.id !== recordedById) return;
  if (canConfirmOwnPayments(actor)) return;
  throw new ForbiddenError(
    "You recorded this payment, so someone else with permission to verify payments has to confirm it. Your role does not allow confirming payments you recorded yourself.",
  );
}

export async function verifyPayment(actor: SessionUser, instalmentId: string, input: unknown) {
  const data = decisionSchema.parse(input);
  const instalment = await prisma.instalment.findUnique({
    where: { id: instalmentId },
    include: { plan: { include: { consultant: true } } },
  });
  if (!instalment) throw new NotFoundError("Instalment not found");
  if (instalment.amountReceivedCents <= 0) {
    throw new ValidationError("Record a payment before verifying it");
  }
  if (data.decision === "confirm") {
    assertCanConfirmPayment(actor, instalment.recordedById);
  } else {
    assertCan(actor, "payment:verify");
    if (!data.reason || data.reason.trim().length < 3) {
      throw new ValidationError("Enter a reason for rejecting this payment");
    }
  }

  const money = formatMoney(instalment.amountReceivedCents, instalment.plan.currency);
  const who = instalment.plan.consultant.name;
  const updated = await prisma.$transaction(async (tx) => {
    const updated = await tx.instalment.update({
      where: { id: instalmentId },
      data:
        data.decision === "confirm"
          ? {
              verificationStatus: "CONFIRMED",
              verifiedById: actor.id,
              verifiedAt: new Date(),
              rejectionReason: null,
            }
          : {
              verificationStatus: "REJECTED",
              verifiedById: actor.id,
              verifiedAt: new Date(),
              rejectionReason: data.reason?.trim() ?? null,
            },
      include: { proofs: true, recordedBy: { select: { id: true, name: true } }, verifiedBy: { select: { id: true, name: true } } },
    });
    await writeAudit(
      {
        actor,
        action: data.decision === "confirm" ? "CONFIRM" : "REJECT",
        entityType: "Payment",
        entityId: instalmentId,
        summary:
          data.decision === "confirm"
            ? `Confirmed ${money} on instalment ${instalment.sequence} for ${who}`
            : `Rejected ${money} on instalment ${instalment.sequence} for ${who}. Reason: ${data.reason?.trim()}`,
        before: { verificationStatus: instalment.verificationStatus, rejectionReason: instalment.rejectionReason },
        after: { verificationStatus: updated.verificationStatus, rejectionReason: updated.rejectionReason },
      },
      tx,
    );
    return updated;
  });
  await afterWrite();
  return toInstalmentView(updated);
}
