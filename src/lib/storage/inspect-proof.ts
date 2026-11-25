import { ValidationError } from "@/lib/errors";

export const PROOF_MIME = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  pdf: "application/pdf",
} as const;

export type ProofKind = {
  mime: (typeof PROOF_MIME)[keyof typeof PROOF_MIME];
  extension: "png" | "jpg" | "webp" | "pdf";
};

const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
export const MAX_PROOFS_PER_PAYMENT = 8;

export function proofMaxBytes(): number {
  const configured = Number(process.env.PROOF_MAX_BYTES || DEFAULT_MAX_BYTES);
  if (!Number.isFinite(configured) || configured < 1) return DEFAULT_MAX_BYTES;
  return configured;
}

export function detectProof(bytes: Buffer): ProofKind | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { mime: "image/png", extension: "png" };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", extension: "jpg" };
  }
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { mime: "image/webp", extension: "webp" };
  }
  if (bytes.length >= 5 && bytes.toString("ascii", 0, 5) === "%PDF-") {
    return { mime: "application/pdf", extension: "pdf" };
  }
  return null;
}

export function assertValidProof(bytes: Buffer, declaredType?: string): ProofKind {
  if (!bytes.length) throw new ValidationError("That file is empty");
  if (bytes.length > proofMaxBytes()) {
    const mb = Math.round(proofMaxBytes() / (1024 * 1024));
    throw new ValidationError(`Each screenshot must be ${mb} MB or smaller`);
  }
  const detected = detectProof(bytes);
  if (!detected) {
    throw new ValidationError("Use a PNG, JPG, WEBP, or PDF file");
  }
  const declared = declaredType?.split(";")[0]?.trim().toLowerCase();
  if (declared && declared !== "application/octet-stream" && declared !== detected.mime) {
    throw new ValidationError("The file contents do not match its type");
  }
  return detected;
}

export function safeProofName(name: string, extension: string): string {
  const base = name.replace(/\\/g, "/").split("/").pop() ?? "proof";
  const cleaned = base.replace(/[^\w.\- ()]+/g, "").slice(0, 120);
  return cleaned || `proof.${extension}`;
}
