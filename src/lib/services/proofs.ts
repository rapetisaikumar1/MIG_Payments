import type { PaymentProof, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertCan, can } from "@/lib/permissions";
import type { SessionUser } from "@/lib/session";
import { loadAs, type ActorInput } from "@/lib/session-user";
import { writeAudit } from "@/lib/audit";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { afterWrite, uploadProofToDrive } from "@/lib/google/sync";
import {
  assertValidProof,
  MAX_PROOFS_PER_PAYMENT,
  PROOF_MIME,
  proofMaxBytes,
  safeProofName,
  type ProofKind,
} from "@/lib/storage/inspect-proof";
import { contentTypeForKey, getProofStorage, type ProofStorage } from "@/lib/storage/proof-storage";

type ProofExtension = ProofKind["extension"];

type StoredProof = {
  storageKey: string;
  bytes: Buffer;
  kind: ProofKind;
  originalName: string;
};

/** Proofs at or below this size are streamed through the app; larger ones redirect to storage. */
export const PROOF_INLINE_MAX_BYTES = 4 * 1024 * 1024;
const PROOF_URL_SECONDS = 60;

function newProofKey(instalmentId: string, extension: ProofExtension) {
  return `${instalmentId}/${crypto.randomUUID().replace(/-/g, "")}.${extension}`;
}

/** Permission, instalment, plan status, and count checks shared by every upload path. */
async function loadInstalmentForAttach(actor: SessionUser, instalmentId: string, count: number) {
  assertCan(actor, "payment:record");
  if (!count) throw new ValidationError("Choose a screenshot to attach");
  const instalment = await prisma.instalment.findUnique({
    where: { id: instalmentId },
    include: { plan: { include: { consultant: true } }, proofs: true },
  });
  if (!instalment) throw new NotFoundError("Instalment not found");
  if (instalment.plan.consultant.archived) {
    throw new ValidationError("This consultant is archived, so screenshots can no longer be added.");
  }
  if (instalment.plan.status === "CANCELLED" || instalment.plan.status === "CLOSED_EARLY") {
    throw new ValidationError("This plan is closed, so screenshots can no longer be added.");
  }
  if (instalment.waived) {
    throw new ValidationError("This instalment was written off, so screenshots can no longer be added.");
  }
  if (instalment.proofs.length + count > MAX_PROOFS_PER_PAYMENT) {
    throw new ValidationError(`A payment can have at most ${MAX_PROOFS_PER_PAYMENT} files`);
  }
  return instalment;
}

type AttachTarget = Awaited<ReturnType<typeof loadInstalmentForAttach>>;

/** Best-effort removal of stored objects that never became proof rows. */
async function discardStored(storage: ProofStorage, keys: string[]) {
  if (!keys.length) return;
  const committed = await prisma.paymentProof
    .findMany({ where: { storageKey: { in: keys } }, select: { storageKey: true } })
    .catch(() => keys.map((storageKey) => ({ storageKey })));
  const keep = new Set(committed.map((row) => row.storageKey));
  await Promise.all(
    keys
      .filter((key) => !keep.has(key))
      .map((key) => storage.remove(key).catch((error) => console.error("Could not remove proof file", key, error))),
  );
}

/** Drive copy, proof rows, verification reset, and audit for files already in proof storage. */
async function commitProofs(
  actor: SessionUser,
  instalment: AttachTarget,
  stored: StoredProof[],
  storage: ProofStorage,
) {
  const instalmentId = instalment.id;
  const rows: Prisma.PaymentProofUncheckedCreateInput[] = [];
  for (const file of stored) {
    const originalName = safeProofName(file.originalName, file.kind.extension);
    let driveFileId: string | null = null;
    let driveUrl: string | null = null;
    try {
      const drive = await uploadProofToDrive({
        name: `${instalment.plan.consultant.name} instalment ${instalment.sequence} ${originalName}`,
        bytes: file.bytes,
        contentType: file.kind.mime,
      });
      driveFileId = drive?.fileId ?? null;
      driveUrl = drive?.url ?? null;
    } catch (error) {
      console.error("Drive proof upload failed", error);
    }
    rows.push({
      instalmentId,
      originalName,
      contentType: file.kind.mime,
      sizeBytes: file.bytes.length,
      storageKey: file.storageKey,
      driveFileId,
      driveUrl,
      uploadedById: actor.id,
    });
  }

  const wasReviewed = instalment.verificationStatus === "CONFIRMED" || instalment.verificationStatus === "REJECTED";
  try {
    await prisma.$transaction(async (tx) => {
      // Re-check the limit under a row lock: the count in loadInstalmentForAttach can't see
      // uploads to the same payment that are committing at the same time.
      await tx.$queryRaw`SELECT 1 FROM "Instalment" WHERE "id" = ${instalmentId} FOR UPDATE`;
      const already = await tx.paymentProof.count({ where: { instalmentId } });
      if (already + rows.length > MAX_PROOFS_PER_PAYMENT) {
        throw new ValidationError(`A payment can have at most ${MAX_PROOFS_PER_PAYMENT} files`);
      }
      const created = [];
      for (const data of rows) created.push(await tx.paymentProof.create({ data }));

      if (wasReviewed && instalment.amountReceivedCents > 0) {
        await tx.instalment.update({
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
      await writeAudit(
        {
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
        },
        tx,
      );
    });
  } catch (error) {
    await discardStored(storage, stored.map((file) => file.storageKey));
    // Two requests finalizing the same upload: the loser hits the unique storage key.
    if ((error as { code?: string } | null)?.code === "P2002") throw new ValidationError("Invalid proof path");
    throw error;
  }

  await afterWrite();
  const fresh = await prisma.instalment.findUniqueOrThrow({
    where: { id: instalmentId },
    include: { proofs: true },
  });
  return fresh.proofs;
}

export async function addProofs(
  actor: SessionUser,
  instalmentId: string,
  files: { bytes: Buffer; declaredType?: string; originalName: string }[],
) {
  const instalment = await loadInstalmentForAttach(actor, instalmentId, files.length);
  const kinds = files.map((file) => assertValidProof(file.bytes, file.declaredType));

  const storage = getProofStorage();
  const stored: StoredProof[] = [];
  try {
    for (let index = 0; index < files.length; index++) {
      const kind = kinds[index];
      const storageKey = newProofKey(instalmentId, kind.extension);
      await storage.put(storageKey, files[index].bytes);
      stored.push({ storageKey, bytes: files[index].bytes, kind, originalName: files[index].originalName });
    }
  } catch (error) {
    await discardStored(storage, stored.map((file) => file.storageKey));
    throw error;
  }
  return commitProofs(actor, instalment, stored, storage);
}

// ---- Direct-to-storage uploads (used when the storage backend can sign upload URLs) ----

const EXTENSION_BY_MIME: Record<string, ProofExtension> = Object.fromEntries(
  Object.entries(PROOF_MIME).map(([extension, mime]) => [mime, extension as ProofExtension]),
);

/** A provisional extension from the browser's type or file name; the real one is detected on finalize. */
function provisionalExtension(file: { name: string; type: string }): ProofExtension {
  const declared = file.type.split(";")[0]?.trim().toLowerCase();
  if (declared && EXTENSION_BY_MIME[declared]) return EXTENSION_BY_MIME[declared];
  const fromName = file.name.split(".").pop()?.toLowerCase();
  if (fromName === "jpeg" || fromName === "jpg") return "jpg";
  if (fromName === "png" || fromName === "webp" || fromName === "pdf") return fromName;
  return "png";
}

export type DirectUploadPlan =
  | { mode: "form" }
  | { mode: "direct"; uploads: { path: string; signedUrl: string; contentType: string }[] };

export async function prepareProofUploads(
  actor: SessionUser,
  instalmentId: string,
  files: { name: string; type: string; size: number }[],
): Promise<DirectUploadPlan> {
  assertCan(actor, "payment:record");
  const storage = getProofStorage();
  if (!storage.createUploadUrl) return { mode: "form" };
  await loadInstalmentForAttach(actor, instalmentId, files.length);
  const max = proofMaxBytes();
  if (files.some((file) => file.size > max)) {
    throw new ValidationError(`Each screenshot must be ${Math.round(max / (1024 * 1024))} MB or smaller`);
  }
  const uploads = [];
  for (const file of files) {
    const path = newProofKey(instalmentId, provisionalExtension(file));
    uploads.push({ path, signedUrl: await storage.createUploadUrl(path), contentType: contentTypeForKey(path) });
  }
  return { mode: "direct", uploads };
}

const UPLOADED_KEY = /^([a-f0-9]{32})\.(png|jpg|webp|pdf)$/;

/** Checks that every path is a fresh upload key for this instalment. Throws before touching storage. */
async function assertUploadedPaths(instalmentId: string, paths: string[]) {
  const prefix = `${instalmentId}/`;
  const ids = new Set<string>();
  for (const path of paths) {
    const match = path.startsWith(prefix) ? UPLOADED_KEY.exec(path.slice(prefix.length)) : null;
    if (!match || ids.has(match[1])) throw new ValidationError("Invalid proof path");
    ids.add(match[1]);
  }
  const existing = await prisma.paymentProof.count({
    where: {
      OR: [...ids].map((id) => ({ storageKey: { startsWith: `${prefix}${id}.` } })),
    },
  });
  if (existing) throw new ValidationError("Invalid proof path");
}

/**
 * Downloads and validates each uploaded object, moving it when its contents are a different
 * type than its provisional extension. If a file fails validation, every uploaded object of
 * the batch is removed (it can never be committed). On any other failure (storage outage, a
 * concurrent finalize of the same upload) only objects this request wrote are removed, so a
 * parallel request that is about to commit the original upload never loses its file.
 */
async function loadUploadedProofs(
  storage: ProofStorage,
  uploads: { path: string; declaredType?: string; originalName: string }[],
): Promise<StoredProof[]> {
  const written = new Set<string>();
  try {
    const loaded = [];
    for (const upload of uploads) {
      const bytes = await storage.get(upload.path);
      if (!bytes) throw new NotFoundError("Screenshot file is missing");
      loaded.push({ upload, bytes });
    }
    const stored: StoredProof[] = [];
    for (const { upload, bytes } of loaded) {
      const kind = assertValidProof(bytes, upload.declaredType);
      let storageKey = upload.path;
      if (!storageKey.endsWith(`.${kind.extension}`)) {
        storageKey = storageKey.replace(/\.[a-z]+$/, `.${kind.extension}`);
        await storage.put(storageKey, bytes);
        written.add(storageKey);
        await storage.remove(upload.path);
      }
      stored.push({ storageKey, bytes, kind, originalName: upload.originalName });
    }
    return stored;
  } catch (error) {
    const invalidFile = error instanceof ValidationError;
    await discardStored(storage, [...written, ...(invalidFile ? uploads.map((upload) => upload.path) : [])]);
    throw error;
  }
}

export async function addUploadedProofs(
  actor: SessionUser,
  instalmentId: string,
  uploads: { path: string; declaredType?: string; originalName: string }[],
) {
  const storage = getProofStorage();
  let instalment: AttachTarget;
  try {
    instalment = await loadInstalmentForAttach(actor, instalmentId, uploads.length);
  } catch (error) {
    // The browser already put these files in this instalment's folder, and they can no longer
    // be committed (plan closed, consultant archived, limit reached): remove them. Only
    // well-formed, uncommitted keys under this instalment are touched.
    if (error instanceof ValidationError) {
      const prefix = `${instalmentId}/`;
      const paths = uploads
        .map((upload) => upload.path)
        .filter((path) => path.startsWith(prefix) && UPLOADED_KEY.test(path.slice(prefix.length)));
      await discardStored(storage, paths);
    }
    throw error;
  }
  await assertUploadedPaths(instalmentId, uploads.map((upload) => upload.path));
  const stored = await loadUploadedProofs(storage, uploads);
  return commitProofs(actor, instalment, stored, storage);
}

export async function removeProof(actor: SessionUser, proofId: string) {
  assertCan(actor, "payment:record");
  const proof = await prisma.paymentProof.findUnique({
    where: { id: proofId },
    include: { instalment: { include: { plan: { include: { consultant: true } } } } },
  });
  if (!proof) throw new NotFoundError("Screenshot not found");
  if (proof.instalment.plan.consultant.archived) {
    throw new ValidationError("This consultant is archived, so screenshots can no longer be changed.");
  }
  if (proof.instalment.plan.status === "CANCELLED" || proof.instalment.plan.status === "CLOSED_EARLY") {
    throw new ValidationError("This plan is closed, so screenshots can no longer be changed.");
  }
  const canRemoveAny = can(actor, "payment:verify");
  if (!canRemoveAny && proof.uploadedById !== actor.id) {
    throw new ForbiddenError("You can only remove screenshots you uploaded");
  }
  const instalment = proof.instalment;
  const wasReviewed = instalment.verificationStatus === "CONFIRMED" || instalment.verificationStatus === "REJECTED";
  await prisma.$transaction(async (tx) => {
    await tx.paymentProof.delete({ where: { id: proofId } });
    if (wasReviewed) {
      await tx.instalment.update({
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
    await writeAudit(
      {
        actor,
        action: "DELETE",
        entityType: "PaymentProof",
        entityId: proof.id,
        summary: `Removed screenshot ${proof.originalName} from instalment ${instalment.sequence} for ${instalment.plan.consultant.name}${wasReviewed ? ". The payment is pending verification again." : ""}`,
      },
      tx,
    );
  });
  // The row is gone, so a failure here only leaves an unreferenced file behind.
  await getProofStorage()
    .remove(proof.storageKey)
    .catch((error) => console.error("Could not remove proof file", proof.storageKey, error));
  await afterWrite();
  return { ok: true };
}

/**
 * Returns the proof's bytes, or, for a large file on a backend that can sign download URLs,
 * a short-lived URL instead so the response stays under the serverless body limit.
 */
export async function readProof(
  actor: ActorInput,
  proofId: string,
): Promise<{ proof: PaymentProof; bytes: Buffer; url?: undefined } | { proof: PaymentProof; url: string; bytes?: undefined }> {
  // Given the route's pending session check, the row lookup runs alongside it and is used
  // only once the check (401/403) has passed; see loadAs.
  const [, proof] = await loadAs(actor, "consultant:view", () =>
    prisma.paymentProof.findUnique({ where: { id: proofId } }),
  );
  if (!proof) throw new NotFoundError("Screenshot not found");
  const storage = getProofStorage();
  if (proof.sizeBytes > PROOF_INLINE_MAX_BYTES && storage.createDownloadUrl) {
    const url = await storage.createDownloadUrl(proof.storageKey, PROOF_URL_SECONDS);
    if (!url) throw new NotFoundError("Screenshot file is missing");
    return { proof, url };
  }
  const bytes = await storage.get(proof.storageKey);
  if (!bytes) throw new NotFoundError("Screenshot file is missing");
  return { proof, bytes };
}
