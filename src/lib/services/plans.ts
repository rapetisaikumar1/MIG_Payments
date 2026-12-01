import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertCan } from "@/lib/permissions";
import type { SessionUser } from "@/lib/session";
import { z } from "zod";
import { planCreateSchema, planScheduleSchema } from "@/lib/validators";
import { writeAudit } from "@/lib/audit";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { isDateOnly, parseDateOnly, todayISO } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { writeOffCents } from "@/lib/closure";
import { afterWrite } from "@/lib/google/sync";
import { toPlanView } from "@/lib/serialize";

type RowInput = { id?: string; dueDate: string; amountCents: number };

// Temporary offset used while renumbering instalments, so no intermediate state
// collides with @@unique([planId, sequence]). Real sequences are far below this.
const SEQUENCE_SHIFT = 1_000_000;

function normalizeRows(rows: RowInput[]) {
  const normalized = rows.map((row) => {
    if (!isDateOnly(row.dueDate)) {
      throw new ValidationError("Each instalment needs a valid date");
    }
    if (!Number.isInteger(row.amountCents) || row.amountCents < 1) {
      throw new ValidationError("Each instalment must be more than zero");
    }
    return row;
  });
  normalized.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const total = normalized.reduce((sum, row) => sum + row.amountCents, 0);
  if (total > 2_000_000_000) {
    throw new ValidationError("That plan total is too large");
  }
  return { rows: normalized, total };
}

async function loadPlan(id: string, db: Prisma.TransactionClient = prisma) {
  const plan = await db.paymentPlan.findUnique({
    where: { id },
    include: { instalments: true, consultant: true, closedBy: { select: { id: true, name: true } } },
  });
  if (!plan) throw new NotFoundError("Payment plan not found");
  return plan;
}

async function refreshPlanStatus(planId: string, db: Prisma.TransactionClient = prisma) {
  const plan = await db.paymentPlan.findUnique({
    where: { id: planId },
    include: { instalments: true },
  });
  if (!plan || plan.status === "CANCELLED" || plan.status === "CLOSED_EARLY") return;
  const fullyPaid =
    plan.instalments.length > 0 &&
    plan.instalments.every((row) => row.amountReceivedCents >= row.amountDueCents);
  const next = fullyPaid ? "COMPLETED" : "ACTIVE";
  if (next !== plan.status) {
    await db.paymentPlan.update({ where: { id: planId }, data: { status: next } });
  }
}

export async function createPlan(actor: SessionUser, consultantId: string, input: unknown) {
  assertCan(actor, "plan:create");
  const data = planCreateSchema.parse(input);
  const consultant = await prisma.consultant.findUnique({ where: { id: consultantId } });
  if (!consultant || consultant.archived) throw new NotFoundError("Consultant not found");
  const { rows, total } = normalizeRows(data.instalments);
  const plan = await prisma.$transaction(async (tx) => {
    const created = await tx.paymentPlan.create({
      data: {
        consultantId,
        label: data.label,
        notes: data.notes?.trim() ? data.notes.trim() : null,
        currency: consultant.currency,
        totalAmountCents: total,
        firstPaymentDate: parseDateOnly(rows[0].dueDate),
        createdById: actor.id,
        instalments: {
          create: rows.map((row, index) => ({
            sequence: index + 1,
            dueDate: parseDateOnly(row.dueDate),
            amountDueCents: row.amountCents,
          })),
        },
      },
      include: { instalments: true },
    });
    await writeAudit(
      {
        actor,
        action: "CREATE",
        entityType: "PaymentPlan",
        entityId: created.id,
        summary: `Created plan “${created.label}” for ${consultant.name} — ${formatMoney(total, consultant.currency)} over ${rows.length} months`,
        after: {
          label: created.label,
          totalAmountCents: total,
          instalments: rows,
        },
      },
      tx,
    );
    return created;
  });
  await afterWrite();
  return toPlanView(plan);
}

export async function updatePlan(actor: SessionUser, planId: string, input: unknown) {
  assertCan(actor, "plan:edit");
  const data = planScheduleSchema.parse(input);
  const existing = await loadPlan(planId);
  if (existing.status === "CLOSED_EARLY") {
    throw new ValidationError("This plan is closed early. An admin has to reopen it before the schedule can change.");
  }
  if (existing.consultant.archived) {
    throw new ValidationError("Restore the consultant before editing this plan.");
  }

  const before = {
    label: existing.label,
    notes: existing.notes,
    status: existing.status,
    totalAmountCents: existing.totalAmountCents,
    instalments: existing.instalments
      .sort((a, b) => a.sequence - b.sequence)
      .map((row) => ({
        id: row.id,
        dueDate: row.dueDate.toISOString().slice(0, 10),
        amountDueCents: row.amountDueCents,
        amountReceivedCents: row.amountReceivedCents,
      })),
  };

  const updated = await prisma.$transaction(async (tx) => {
    const patch: Prisma.PaymentPlanUpdateInput = {};
    if (data.label) patch.label = data.label;
    if (data.notes !== undefined) patch.notes = data.notes?.trim() ? data.notes.trim() : null;
    if (data.status) patch.status = data.status;

    if (data.instalments) {
      const { rows, total } = normalizeRows(data.instalments);
      const keptIds = new Set(rows.map((row) => row.id).filter(Boolean) as string[]);
      // The same instalment listed twice would be updated twice (keeping one row) while the
      // plan total counted it twice, leaving the total out of step with the schedule.
      if (keptIds.size !== rows.filter((row) => row.id).length) {
        throw new ValidationError("Each instalment can appear only once. Reload the page and try again.");
      }
      for (const current of existing.instalments) {
        if (!keptIds.has(current.id) && current.amountReceivedCents > 0) {
          throw new ValidationError(
            `Instalment ${current.sequence} already has a payment recorded and cannot be removed.`,
          );
        }
      }
      for (const row of rows) {
        if (!row.id) continue;
        const current = existing.instalments.find((item) => item.id === row.id);
        if (!current) throw new ValidationError("One of the instalments no longer exists. Reload the page.");
        if (row.amountCents < current.amountReceivedCents) {
          throw new ValidationError(
            `Instalment ${current.sequence} cannot be less than the ${formatMoney(current.amountReceivedCents, existing.currency)} already received.`,
          );
        }
      }

      const removed = existing.instalments.filter((row) => !keptIds.has(row.id));
      if (removed.length) {
        await tx.instalment.deleteMany({ where: { id: { in: removed.map((row) => row.id) } } });
      }
      // Move kept rows out of the way first; renumbering them one by one would
      // otherwise hit the unique (planId, sequence) constraint when the order changes.
      if (keptIds.size) {
        await tx.instalment.updateMany({
          where: { id: { in: [...keptIds] } },
          data: { sequence: { increment: SEQUENCE_SHIFT } },
        });
      }

      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index];
        const sequence = index + 1;
        if (row.id) {
          await tx.instalment.update({
            where: { id: row.id },
            data: {
              sequence,
              dueDate: parseDateOnly(row.dueDate),
              amountDueCents: row.amountCents,
              updatedById: actor.id,
            },
          });
        } else {
          await tx.instalment.create({
            data: {
              planId,
              sequence,
              dueDate: parseDateOnly(row.dueDate),
              amountDueCents: row.amountCents,
              updatedById: actor.id,
            },
          });
        }
      }
      patch.totalAmountCents = total;
      patch.firstPaymentDate = parseDateOnly(rows[0].dueDate);
    }

    if (Object.keys(patch).length) {
      await tx.paymentPlan.update({ where: { id: planId }, data: patch });
    }

    await refreshPlanStatus(planId, tx);
    const updated = await loadPlan(planId, tx);
    await writeAudit(
      {
        actor,
        action: "UPDATE",
        entityType: "PaymentPlan",
        entityId: planId,
        summary: `Updated plan “${updated.label}” for ${updated.consultant.name}`,
        before,
        after: {
          label: updated.label,
          notes: updated.notes,
          status: updated.status,
          totalAmountCents: updated.totalAmountCents,
        },
      },
      tx,
    );
    return updated;
  }, { timeout: 15000 });
  await afterWrite();
  return toPlanView(updated);
}

export async function deletePlan(actor: SessionUser, planId: string) {
  assertCan(actor, "plan:delete");
  const existing = await loadPlan(planId);
  const received = existing.instalments.reduce((sum, row) => sum + row.amountReceivedCents, 0);
  if (received > 0) {
    throw new ValidationError("This plan has payments recorded. Cancel it instead of deleting it.");
  }
  await prisma.$transaction(async (tx) => {
    await tx.paymentPlan.delete({ where: { id: planId } });
    await writeAudit(
      {
        actor,
        action: "DELETE",
        entityType: "PaymentPlan",
        entityId: planId,
        summary: `Deleted plan “${existing.label}” for ${existing.consultant.name}`,
        before: { label: existing.label, totalAmountCents: existing.totalAmountCents },
      },
      tx,
    );
  });
  await afterWrite();
  return { ok: true };
}

const closeSchema = z.object({
  reason: z.enum(["JOB_LOSS", "SETTLEMENT", "WRITE_OFF", "OTHER"]),
  notes: z.string().trim().min(3, "Add a note explaining the closure").max(1000),
  closureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the closure date"),
});

const CLOSURE_LABELS = {
  JOB_LOSS: "Job loss",
  SETTLEMENT: "Settlement/negotiated",
  WRITE_OFF: "Write-off",
  OTHER: "Other",
} as const;

export async function closePlanEarly(actor: SessionUser, planId: string, input: unknown) {
  assertCan(actor, "plan:close");
  const data = closeSchema.parse(input);
  if (!isDateOnly(data.closureDate)) throw new ValidationError("Enter the closure date");
  if (data.closureDate > todayISO()) throw new ValidationError("Closure date cannot be in the future");
  const existing = await loadPlan(planId);
  if (existing.status === "CLOSED_EARLY") throw new ValidationError("This plan is already closed");
  if (existing.status === "CANCELLED") throw new ValidationError("A cancelled plan cannot be closed early");
  if (existing.status === "COMPLETED") throw new ValidationError("This plan is already paid in full");

  const writtenOff = writeOffCents(existing.instalments);
  const confirmed = existing.instalments.reduce(
    (sum, row) => sum + (row.verificationStatus === "CONFIRMED" ? row.amountReceivedCents : 0),
    0,
  );

  const unpaid = existing.instalments.filter((row) => row.amountReceivedCents < row.amountDueCents);
  await prisma.$transaction(async (tx) => {
    await tx.paymentPlan.update({
      where: { id: planId },
      data: {
        status: "CLOSED_EARLY",
        closureReason: data.reason,
        closureNotes: data.notes,
        closureDate: parseDateOnly(data.closureDate),
        closedById: actor.id,
        closedAt: new Date(),
      },
    });
    if (unpaid.length) {
      await tx.instalment.updateMany({
        where: { id: { in: unpaid.map((row) => row.id) } },
        data: { waived: true },
      });
    }
    await writeAudit(
      {
        actor,
        action: "CLOSE",
        entityType: "PaymentPlan",
        entityId: planId,
        summary: `Closed “${existing.label}” for ${existing.consultant.name} early (${CLOSURE_LABELS[data.reason]}). Confirmed received ${formatMoney(confirmed, existing.currency)}. Wrote off ${formatMoney(writtenOff, existing.currency)}.`,
        before: { status: existing.status },
        after: {
          status: "CLOSED_EARLY",
          reason: data.reason,
          notes: data.notes,
          closureDate: data.closureDate,
          confirmedCents: confirmed,
          writtenOffCents: writtenOff,
        },
      },
      tx,
    );
  });

  await afterWrite();
  return toPlanView(await loadPlan(planId));
}

export async function reopenPlan(actor: SessionUser, planId: string, input: unknown) {
  assertCan(actor, "plan:reopen");
  const data = z.object({ reason: z.string().trim().min(3, "Add a reason for reopening").max(1000) }).parse(input);
  const existing = await loadPlan(planId);
  if (existing.status !== "CLOSED_EARLY") throw new ValidationError("Only a plan closed early can be reopened");
  const fullyPaid = existing.instalments.every((row) => row.amountReceivedCents >= row.amountDueCents);
  await prisma.$transaction(async (tx) => {
    await tx.instalment.updateMany({ where: { planId }, data: { waived: false } });
    await tx.paymentPlan.update({
      where: { id: planId },
      data: {
        status: fullyPaid ? "COMPLETED" : "ACTIVE",
        closureReason: null,
        closureNotes: null,
        closureDate: null,
        closedById: null,
        closedAt: null,
      },
    });
    await writeAudit(
      {
        actor,
        action: "REOPEN",
        entityType: "PaymentPlan",
        entityId: planId,
        summary: `Reopened “${existing.label}” for ${existing.consultant.name}. Reason: ${data.reason}`,
        before: {
          status: existing.status,
          closureReason: existing.closureReason,
          closureDate: existing.closureDate ? existing.closureDate.toISOString().slice(0, 10) : null,
          closureNotes: existing.closureNotes,
        },
        after: { status: fullyPaid ? "COMPLETED" : "ACTIVE", reason: data.reason },
      },
      tx,
    );
  });
  await afterWrite();
  return toPlanView(await loadPlan(planId));
}

export { refreshPlanStatus };
