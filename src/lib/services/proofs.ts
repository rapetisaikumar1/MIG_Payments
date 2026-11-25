import { prisma } from "@/lib/prisma";
import { assertCan } from "@/lib/permissions";
import type { SessionUser } from "@/lib/session";
import { writeAudit } from "@/lib/audit";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { afterWrite, uploadProofToDrive } from "@/lib/google/sync";
import { assertValidProof, MAX_PROOFS_PER_PAYMENT, safeProofName } from "@/lib/storage/inspect-proof";
import { getProofStorage } from "@/lib/storage/proof-storage";

const proofInclude = { proofs: true, recordedBy: true, verifiedBy: true } as const;

export async function addProofs(
  actor: SessionUser,
  instalmentId: string,
  files: { bytes: Buffer; declaredType?: string; originalName: string }[],
) {
  assertCan(actor.role, "payment:record");
  if (!files.length) throw new ValidationError("Choose a screenshot to attach");
  const instalment = await prisma.instalment.findUnique({
    where: { id: instalmentId },
    include: { plan: { include: { consultant: true } }, proofs: true },
  });
  if (!instalment) throw new NotFoundError("Instalment not found");
  if (instalment.plan.status === "CANCELLED" || instalment.plan.status === "CLOSED_EARLY") {
    throw new ValidationError("This plan is closed, so screenshots can no longer be added.");
  }
  if (instalment.proofs.length + files.length > MAX_PROOFS_PER_PAYMENT) {
    throw new ValidationError(`A payment can have at most ${MAX_PROOFS_PER_PAYMENT} files`);
  }

  const storage = getProofStorage();
  const created = [];
  for (const file of files) {
    const kind = assertValidProof(file.bytes, file.declaredType);
    const id = crypto.randomUUID().replace(/-/g, "");
    const storageKey = `${instalmentId}/${id}.${kind.extension}`;
    await storage.put(storageKey, file.bytes);
    let driveFileId: string | null = null;
    let driveUrl: string | null = null;
    try {
      const drive = await uploadProofToDrive({
        name: `${instalment.plan.consultant.name} instalment ${instalment.sequence} ${safeProofName(file.originalName, kind.extension)}`,
        bytes: file.bytes,
        contentType: kind.mime,
      });
      driveFileId = drive?.fileId ?? null;
      driveUrl = drive?.url ?? null;
    } catch (error) {
      console.error("Drive proof upload failed", error);
    }
    const proof = await prisma.paymentProof.create({
      data: {
        instalmentId,
        originalName: safeProofName(file.originalName, kind.extension),
        contentType: kind.mime,
        sizeBytes: file.bytes.length,
        storageKey,
        driveFileId,
        driveUrl,
        uploadedById: actor.id,
      },
    });
    created.push(proof);
  }

  const wasReviewed = instalment.verificationStatus === "CONFIRMED" || instalment.verificationStatus === "REJECTED";
  if (wasReviewed && instalment.amountReceivedCents > 0) {
    await prisma.instalment.update({
      where: { id: instalmentId },
      data: {
        verificationStatus: "PENDING",
        verifiedById: null,
        verifiedAt: null,
        rejectionReason: null,
        recordedById: actor.id,
        recordedAt: new Date(),
        updatedById: actor.id,
      },
    });
  }

  const names = created.map((proof) => proof.originalName).join(", ");
  await writeAudit({
    actor,
    action: "ATTACH",
    entityType: "PaymentProof",
    entityId: instalmentId,
    summary: wasReviewed
      ? `Attached ${names} to instalment ${instalment.sequence} for ${instalment.plan.consultant.name}. The payment is pending verification again.`
      : `Attached ${names} to instalment ${instalment.sequence} for ${instalment.plan.consultant.name}`,
    after: {
      proofIds: created.map((proof) => proof.id),
      driveUrls: created.map((proof) => proof.driveUrl).filter(Boolean),
    },
  });
  await afterWrite();
  const fresh = await prisma.instalment.findUniqueOrThrow({
    where: { id: instalmentId },
    include: proofInclude,
  });
  return fresh.proofs;
}

export async function removeProof(actor: SessionUser, proofId: string) {
  assertCan(actor.role, "payment:record");
  const proof = await prisma.paymentProof.findUnique({
    where: { id: proofId },
    include: { instalment: { include: { plan: { include: { consultant: true } } } } },
  });
  if (!proof) throw new NotFoundError("Screenshot not found");
  const canRemoveAny = actor.role === "ADMIN" || actor.role === "ACCOUNTS_MANAGER";
  if (!canRemoveAny && proof.uploadedById !== actor.id) {
    throw new ForbiddenError("You can only remove screenshots you uploaded");
  }
  await getProofStorage().remove(proof.storageKey);
  await prisma.paymentProof.delete({ where: { id: proofId } });
  const instalment = proof.instalment;
  const wasReviewed = instalment.verificationStatus === "CONFIRMED" || instalment.verificationStatus === "REJECTED";
  if (wasReviewed) {
    await prisma.instalment.update({
      where: { id: instalment.id },
      data: {
        verificationStatus: "PENDING",
        verifiedById: null,
        verifiedAt: null,
        rejectionReason: null,
        recordedById: actor.id,
        recordedAt: new Date(),
        updatedById: actor.id,
      },
    });
  }
  await writeAudit({
    actor,
    action: "DELETE",
    entityType: "PaymentProof",
    entityId: proof.id,
    summary: `Removed screenshot ${proof.originalName} from instalment ${instalment.sequence} for ${instalment.plan.consultant.name}${wasReviewed ? ". The payment is pending verification again." : ""}`,
  });
  await afterWrite();
  return { ok: true };
}

export async function readProof(actor: SessionUser, proofId: string) {
  assertCan(actor.role, "consultant:view");
  const proof = await prisma.paymentProof.findUnique({ where: { id: proofId } });
  if (!proof) throw new NotFoundError("Screenshot not found");
  const bytes = await getProofStorage().get(proof.storageKey);
  if (!bytes) throw new NotFoundError("Screenshot file is missing");
  return { proof, bytes };
}
