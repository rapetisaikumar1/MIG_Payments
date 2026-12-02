/**
 * Client-side rules for payment proof files (transaction screenshots). The server re-checks
 * everything (see `@/lib/storage/inspect-proof`); these only give early, friendly feedback.
 */

/** Value for an `<input type="file" accept>`. */
export const PROOF_ACCEPT = "image/png,image/jpeg,image/webp,application/pdf";
/** Largest file accepted, in bytes. */
export const PROOF_MAX_BYTES = 8 * 1024 * 1024;
/** Most files one payment (instalment) can hold. */
export const PROOF_MAX_FILES = 8;

const ALLOWED = new Set(PROOF_ACCEPT.split(","));
const ALLOWED_NAME = /\.(png|jpe?g|webp|pdf)$/i;

/** Why `file` can't be attached, or null when it is fine. */
export function checkProofFile(file: File): string | null {
  const named = ALLOWED_NAME.test(file.name);
  if (file.type && !ALLOWED.has(file.type) && !named) {
    return `${file.name || "That file"} must be a PNG, JPG, WEBP, or PDF`;
  }
  if (!file.type && !named) return "Use a PNG, JPG, WEBP, or PDF";
  if (file.size > PROOF_MAX_BYTES) return `${file.name || "That file"} is larger than 8 MB`;
  return null;
}

/** Shown when more files are added than the payment has room for. */
export function proofLimitMessage(room: number) {
  return `A payment can have at most ${PROOF_MAX_FILES} files. ${room ? `Only ${room} more can be added.` : "Remove one first."}`;
}

/** True for PDFs (by type, or by name when the browser gave no type). */
export function isPdfFile(file: File) {
  return file.type === "application/pdf" || (!file.type && /\.pdf$/i.test(file.name));
}
