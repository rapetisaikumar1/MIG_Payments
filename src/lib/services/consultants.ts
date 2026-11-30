import type { Currency } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertCan } from "@/lib/permissions";
import type { SessionUser } from "@/lib/session";
import { consultantSchema } from "@/lib/validators";
import { writeAudit } from "@/lib/audit";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { afterWrite } from "@/lib/google/sync";
import { toConsultantView } from "@/lib/serialize";

function emptyToNull(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export async function createConsultant(actor: SessionUser, input: unknown) {
  assertCan(actor, "consultant:create");
  const data = consultantSchema.parse(input);
  const duplicate = await prisma.consultant.findUnique({ where: { email: data.email.toLowerCase() } });
  if (duplicate) {
    throw new ValidationError(
      duplicate.archived
        ? `${duplicate.name} already uses this email and is archived. Restore that profile instead.`
        : `A consultant with email ${data.email} already exists (${duplicate.name}).`,
    );
  }
  const created = await prisma.$transaction(async (tx) => {
    const created = await tx.consultant.create({
      data: {
        name: data.name,
        phone: data.phone,
        email: data.email.toLowerCase(),
        currency: data.currency,
        notes: emptyToNull(data.notes),
        createdById: actor.id,
      },
    });
    await writeAudit(
      {
        actor,
        action: "CREATE",
        entityType: "Consultant",
        entityId: created.id,
        summary: `Created consultant ${created.name} (${created.currency})`,
        after: toConsultantView(created),
      },
      tx,
    );
    return created;
  });
  await afterWrite();
  return toConsultantView(created);
}

export async function updateConsultant(actor: SessionUser, id: string, input: unknown) {
  assertCan(actor, "consultant:edit");
  const data = consultantSchema.parse(input);
  const existing = await prisma.consultant.findUnique({
    where: { id },
    include: { _count: { select: { plans: true } } },
  });
  if (!existing) throw new NotFoundError("Consultant not found");
  if (existing.currency !== data.currency && existing._count.plans > 0) {
    throw new ValidationError("Currency stays fixed once a payment plan exists.");
  }
  const email = data.email.toLowerCase();
  if (email !== existing.email) {
    const duplicate = await prisma.consultant.findUnique({ where: { email } });
    if (duplicate) {
      throw new ValidationError(`A consultant with email ${email} already exists (${duplicate.name}).`);
    }
  }
  const updated = await prisma.$transaction(async (tx) => {
    const updated = await tx.consultant.update({
      where: { id },
      data: {
        name: data.name,
        phone: data.phone,
        email,
        currency: data.currency as Currency,
        notes: emptyToNull(data.notes),
      },
    });
    await writeAudit(
      {
        actor,
        action: "UPDATE",
        entityType: "Consultant",
        entityId: id,
        summary: `Updated consultant ${updated.name}`,
        before: { name: existing.name, phone: existing.phone, email: existing.email, currency: existing.currency, notes: existing.notes },
        after: { name: updated.name, phone: updated.phone, email: updated.email, currency: updated.currency, notes: updated.notes },
      },
      tx,
    );
    return updated;
  });
  await afterWrite();
  return toConsultantView(updated);
}

export async function setConsultantArchived(actor: SessionUser, id: string, archived: boolean) {
  assertCan(actor, "consultant:archive");
  const existing = await prisma.consultant.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Consultant not found");
  const updated = await prisma.$transaction(async (tx) => {
    const updated = await tx.consultant.update({
      where: { id },
      data: { archived },
    });
    await writeAudit(
      {
        actor,
        action: archived ? "ARCHIVE" : "RESTORE",
        entityType: "Consultant",
        entityId: id,
        summary: archived
          ? `Archived consultant ${existing.name}`
          : `Restored consultant ${existing.name}`,
        before: { archived: existing.archived },
        after: { archived },
      },
      tx,
    );
    return updated;
  });
  await afterWrite();
  return toConsultantView(updated);
}
