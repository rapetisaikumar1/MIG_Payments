import { beforeEach, afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createConsultant } from "@/lib/services/consultants";
import { createPlan } from "@/lib/services/plans";
import { addProofs, addUploadedProofs, prepareProofUploads, readProof, removeProof } from "@/lib/services/proofs";
import { LocalProofStorage, setProofStorage, type ProofStorage } from "@/lib/storage/proof-storage";
import { solidPng } from "@/lib/storage/solid-png";
import { makeUser } from "./helpers";

/** In-memory backend that, like Supabase, can sign upload and download URLs. */
class MemoryStorage implements ProofStorage {
  objects = new Map<string, Buffer>();
  async put(key: string, bytes: Buffer) {
    if (this.objects.has(key)) throw new Error("exists");
    this.objects.set(key, bytes);
  }
  async get(key: string) {
    return this.objects.get(key) ?? null;
  }
  async remove(key: string) {
    this.objects.delete(key);
  }
  async createUploadUrl(key: string) {
    return `https://storage.test/upload/${key}`;
  }
  async createDownloadUrl(key: string) {
    return this.objects.has(key) ? `https://storage.test/download/${key}` : null;
  }
}

let storage: MemoryStorage;

async function setup() {
  const staff = await makeUser("ACCOUNTS_STAFF", "upload-staff@example.com");
  const manager = await makeUser("ADMIN", "upload-manager@example.com");
  const consultant = await createConsultant(manager, {
    name: "Upload Person",
    currency: "USD",
  });
  const plan = await createPlan(manager, consultant.id, {
    label: "Upload placement",
    instalments: [{ dueDate: "2026-01-15", amountCents: 10_000 }],
  });
  return { staff, instalmentId: plan.instalments[0].id };
}

const HEX = "0123456789abcdef0123456789abcdef";
const pdf = Buffer.from("%PDF-1.7\n%test\n");

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE "PaymentProof", "AuditLog", "SyncJob", "Instalment", "PaymentPlan", "Consultant", "User", "SyncState" RESTART IDENTITY CASCADE`,
  );
  storage = new MemoryStorage();
  setProofStorage(storage);
});

afterAll(() => setProofStorage(null));

describe("direct proof uploads", () => {
  it("tells the client to use a multipart form when storage cannot sign uploads", async () => {
    const { staff, instalmentId } = await setup();
    setProofStorage(new LocalProofStorage());
    await expect(prepareProofUploads(staff, instalmentId, [{ name: "a.png", type: "image/png", size: 10 }])).resolves.toEqual({
      mode: "form",
    });
  });

  it("signs one upload per file after the same checks as a form upload", async () => {
    const { staff, instalmentId } = await setup();
    const plan = await prepareProofUploads(staff, instalmentId, [
      { name: "wire.png", type: "image/png", size: 100 },
      { name: "scan.JPEG", type: "", size: 100 },
      { name: "doc", type: "application/pdf", size: 100 },
    ]);
    if (plan.mode !== "direct") throw new Error("expected direct mode");
    expect(plan.uploads.map((upload) => upload.path.split(".").pop())).toEqual(["png", "jpg", "pdf"]);
    expect(plan.uploads.map((upload) => upload.contentType)).toEqual(["image/png", "image/jpeg", "application/pdf"]);
    for (const upload of plan.uploads) {
      expect(upload.path).toMatch(new RegExp(`^${instalmentId}/[a-f0-9]{32}\\.(png|jpg|pdf)$`));
      expect(upload.signedUrl).toBe(`https://storage.test/upload/${upload.path}`);
    }

    await expect(prepareProofUploads(staff, instalmentId, [])).rejects.toThrow("Choose a screenshot to attach");
    await expect(prepareProofUploads(staff, "missing", [{ name: "a.png", type: "image/png", size: 1 }])).rejects.toThrow(
      "Instalment not found",
    );
    await expect(
      prepareProofUploads(staff, instalmentId, [{ name: "big.png", type: "image/png", size: 8 * 1024 * 1024 + 1 }]),
    ).rejects.toThrow("Each screenshot must be 8 MB or smaller");
    const nine = Array.from({ length: 9 }, () => ({ name: "a.png", type: "image/png", size: 1 }));
    await expect(prepareProofUploads(staff, instalmentId, nine)).rejects.toThrow("A payment can have at most 8 files");
  });

  it("records uploaded files and rejects replays", async () => {
    const { staff, instalmentId } = await setup();
    const path = `${instalmentId}/${HEX}.png`;
    storage.objects.set(path, solidPng(4, 4));
    const proofs = await addUploadedProofs(staff, instalmentId, [
      { path, declaredType: "image/png", originalName: "wire.png" },
    ]);
    expect(proofs).toHaveLength(1);
    expect(proofs[0]).toMatchObject({ storageKey: path, originalName: "wire.png", contentType: "image/png" });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "ATTACH" } });
    expect(audit.summary).toBe("Attached wire.png to instalment 1 for Upload Person");

    await expect(
      addUploadedProofs(staff, instalmentId, [{ path, declaredType: "image/png", originalName: "wire.png" }]),
    ).rejects.toThrow("Invalid proof path");
    expect(storage.objects.has(path)).toBe(true);
    expect(await prisma.paymentProof.count()).toBe(1);
  });

  it("moves a file whose contents differ from its provisional extension", async () => {
    const { staff, instalmentId } = await setup();
    const path = `${instalmentId}/${HEX}.png`;
    storage.objects.set(path, pdf);
    const [proof] = await addUploadedProofs(staff, instalmentId, [{ path, declaredType: "", originalName: "statement" }]);
    expect(proof.storageKey).toBe(`${instalmentId}/${HEX}.pdf`);
    expect(proof.contentType).toBe("application/pdf");
    expect(proof.originalName).toBe("statement");
    expect([...storage.objects.keys()]).toEqual([`${instalmentId}/${HEX}.pdf`]);
  });

  it("removes every file of the batch when one fails validation", async () => {
    const { staff, instalmentId } = await setup();
    const good = `${instalmentId}/${HEX}.png`;
    const bad = `${instalmentId}/${"f".repeat(32)}.png`;
    const moved = `${instalmentId}/${"e".repeat(32)}.png`;
    storage.objects.set(good, solidPng(4, 4));
    storage.objects.set(moved, pdf);
    storage.objects.set(bad, Buffer.from("nope"));
    await expect(
      addUploadedProofs(staff, instalmentId, [
        { path: good, declaredType: "image/png", originalName: "a.png" },
        { path: moved, declaredType: "application/pdf", originalName: "b.pdf" },
        { path: bad, declaredType: "image/png", originalName: "c.png" },
      ]),
    ).rejects.toThrow("Use a PNG, JPG, WEBP, or PDF file");
    expect(storage.objects.size).toBe(0);
    expect(await prisma.paymentProof.count()).toBe(0);

    storage.objects.set(good, pdf);
    await expect(
      addUploadedProofs(staff, instalmentId, [{ path: good, declaredType: "image/png", originalName: "a.png" }]),
    ).rejects.toThrow("The file contents do not match its type");
    expect(storage.objects.size).toBe(0);

    await expect(
      addUploadedProofs(staff, instalmentId, [{ path: good, declaredType: "image/png", originalName: "a.png" }]),
    ).rejects.toThrow("Screenshot file is missing");
  });

  it("keeps uploads another request may still commit when a finalize fails for a non-validation reason", async () => {
    const { staff, instalmentId } = await setup();
    const first = `${instalmentId}/${HEX}.png`;
    const second = `${instalmentId}/${"d".repeat(32)}.png`;
    storage.objects.set(first, solidPng(4, 4));
    storage.objects.set(second, solidPng(4, 4));
    const get = storage.get.bind(storage);
    storage.get = async (key) => {
      if (key === second) throw new Error("storage unavailable");
      return get(key);
    };
    await expect(
      addUploadedProofs(staff, instalmentId, [
        { path: first, declaredType: "image/png", originalName: "a.png" },
        { path: second, declaredType: "image/png", originalName: "b.png" },
      ]),
    ).rejects.toThrow("storage unavailable");
    expect(storage.objects.has(first)).toBe(true);
    expect(storage.objects.has(second)).toBe(true);

    // A concurrent finalize already moved the file to its real extension: this request must
    // not delete the moved copy it failed to write.
    storage.get = get;
    const jpegLabelledPng = `${instalmentId}/${"c".repeat(32)}.png`;
    const movedByOther = `${instalmentId}/${"c".repeat(32)}.pdf`;
    storage.objects.set(jpegLabelledPng, pdf);
    storage.objects.set(movedByOther, pdf);
    await expect(
      addUploadedProofs(staff, instalmentId, [{ path: jpegLabelledPng, declaredType: "", originalName: "statement" }]),
    ).rejects.toThrow("exists");
    expect(storage.objects.has(movedByOther)).toBe(true);
    expect(await prisma.paymentProof.count()).toBe(0);
  });

  it("rejects paths that are not fresh upload keys for this instalment without touching storage", async () => {
    const { staff, instalmentId } = await setup();
    const other = `otherinstalment/${HEX}.png`;
    storage.objects.set(other, solidPng(4, 4));
    for (const paths of [
      [other],
      [`${instalmentId}/not-hex.png`],
      [`${instalmentId}/${HEX}.gif`],
      [`${instalmentId}/../${HEX}.png`],
      [`${instalmentId}/${HEX}.png`, `${instalmentId}/${HEX}.jpg`],
    ]) {
      await expect(
        addUploadedProofs(
          staff,
          instalmentId,
          paths.map((path) => ({ path, declaredType: "image/png", originalName: "a.png" })),
        ),
      ).rejects.toThrow("Invalid proof path");
    }
    expect(storage.objects.has(other)).toBe(true);
  });

  it("removes the row before the file and redirects large downloads", async () => {
    const { staff, instalmentId } = await setup();
    const [small] = await addProofs(staff, instalmentId, [
      { bytes: solidPng(4, 4), declaredType: "image/png", originalName: "small.png" },
    ]);
    const read = await readProof(staff, small.id);
    expect(read.bytes?.equals(solidPng(4, 4))).toBe(true);
    expect(read.url).toBeUndefined();

    await prisma.paymentProof.update({ where: { id: small.id }, data: { sizeBytes: 5 * 1024 * 1024 } });
    expect((await readProof(staff, small.id)).url).toBe(`https://storage.test/download/${small.storageKey}`);

    const order: string[] = [];
    const remove = storage.remove.bind(storage);
    storage.remove = async (key) => {
      order.push(`file:${await prisma.paymentProof.count({ where: { storageKey: key } })}`);
      await remove(key);
    };
    await removeProof(staff, small.id);
    expect(order).toEqual(["file:0"]);
    expect(storage.objects.size).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "DELETE" } })).toBe(1);
  });
});

describe("attachment guards", () => {
  const png = () => ({ bytes: solidPng(4, 4), declaredType: "image/png", originalName: "receipt.png" });

  it("never exceeds the per-payment limit when uploads run at the same time", async () => {
    const { staff, instalmentId } = await setup();
    await addProofs(staff, instalmentId, Array.from({ length: 6 }, png));
    const results = await Promise.allSettled([
      addProofs(staff, instalmentId, [png(), png()]),
      addProofs(staff, instalmentId, [png(), png()]),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.paymentProof.count({ where: { instalmentId } })).toBe(8);
    // The refused batch leaves nothing behind in storage.
    expect(storage.objects.size).toBe(8);
  });

  it("refuses new files and removals once the consultant is archived or the plan is closed", async () => {
    const { staff, instalmentId } = await setup();
    const [proof] = await addProofs(staff, instalmentId, [png()]);
    const instalment = await prisma.instalment.findUniqueOrThrow({ where: { id: instalmentId }, include: { plan: true } });

    await prisma.consultant.update({ where: { id: instalment.plan.consultantId }, data: { archived: true } });
    await expect(addProofs(staff, instalmentId, [png()])).rejects.toThrow(/archived/);
    await expect(removeProof(staff, proof.id)).rejects.toThrow(/archived/);

    await prisma.consultant.update({ where: { id: instalment.plan.consultantId }, data: { archived: false } });
    await prisma.paymentPlan.update({ where: { id: instalment.planId }, data: { status: "CANCELLED" } });
    await expect(removeProof(staff, proof.id)).rejects.toThrow(/closed/);
    expect(await prisma.paymentProof.count({ where: { instalmentId } })).toBe(1);
  });

  it("removes already-uploaded objects when finalizing is refused", async () => {
    const { staff, instalmentId } = await setup();
    const plan = await prepareProofUploads(staff, instalmentId, [{ name: "a.png", type: "image/png", size: 100 }]);
    if (plan.mode !== "direct") throw new Error("expected direct mode");
    const [upload] = plan.uploads;
    await storage.put(upload.path, solidPng(4, 4));
    await addProofs(staff, instalmentId, Array.from({ length: 8 }, png));
    await expect(
      addUploadedProofs(staff, instalmentId, [{ path: upload.path, declaredType: "image/png", originalName: "a.png" }]),
    ).rejects.toThrow(/at most 8/);
    expect(storage.objects.has(upload.path)).toBe(false);
  });
});
