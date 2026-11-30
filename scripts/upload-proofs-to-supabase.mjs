// Copy payment-proof files from local disk into the private Supabase Storage bucket,
// keeping each file's storage key, then verify every PaymentProof row has an
// identical object (sha256) in the bucket. Idempotent: existing identical objects are skipped.
//
//   DATABASE_URL               the Supabase database that now holds the PaymentProof rows
//   SUPABASE_URL               https://<project-ref>.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY  service-role / secret key (server-side only)
//   SUPABASE_PROOF_BUCKET      default "payment-proofs"
//   PROOF_STORAGE_DIR          where the files are today, default ./data/proofs
//
// Run: node --env-file=.env scripts/upload-proofs-to-supabase.mjs
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const bucket = process.env.SUPABASE_PROOF_BUCKET || "payment-proofs";
const root = process.env.PROOF_STORAGE_DIR?.trim() || path.join(process.cwd(), "data", "proofs");
if (!url || !key) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const maxBytes = Number(process.env.PROOF_MAX_BYTES || 8 * 1024 * 1024);
const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const prisma = new PrismaClient();
const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");

async function ensureBucket() {
  const { data } = await supabase.storage.getBucket(bucket);
  if (data) {
    if (data.public) throw new Error(`Bucket ${bucket} is public. Make it private before uploading proofs.`);
    return;
  }
  const { error } = await supabase.storage.createBucket(bucket, {
    public: false,
    fileSizeLimit: maxBytes,
    allowedMimeTypes: ["image/png", "image/jpeg", "image/webp", "application/pdf"],
  });
  if (error) throw error;
  console.log(`Created private bucket ${bucket}`);
}

async function remoteBytes(storageKey) {
  const { data, error } = await supabase.storage.from(bucket).download(storageKey);
  if (error) return null;
  return Buffer.from(await data.arrayBuffer());
}

await ensureBucket();
const proofs = await prisma.paymentProof.findMany({ select: { storageKey: true, contentType: true, sizeBytes: true } });
let uploaded = 0, skipped = 0;
const problems = [];
for (const proof of proofs) {
  let local = null;
  try {
    local = await fs.readFile(path.resolve(root, proof.storageKey));
  } catch {
    // Not on this disk: fine if it is already in the bucket (checked below).
  }
  const existing = await remoteBytes(proof.storageKey);
  if (existing && (!local || sha(existing) === sha(local))) {
    skipped++;
  } else if (existing && local) {
    problems.push(`${proof.storageKey}: bucket copy differs from local file (left untouched)`);
    continue;
  } else if (!local) {
    problems.push(`${proof.storageKey}: missing locally and in the bucket`);
    continue;
  } else {
    const { error } = await supabase.storage
      .from(bucket)
      .upload(proof.storageKey, local, { contentType: proof.contentType, upsert: false });
    if (error) {
      problems.push(`${proof.storageKey}: upload failed: ${error.message}`);
      continue;
    }
    uploaded++;
  }
  const check = await remoteBytes(proof.storageKey);
  if (!check || check.length !== proof.sizeBytes || (local && sha(check) !== sha(local))) {
    problems.push(`${proof.storageKey}: verification failed after upload`);
  }
}
await prisma.$disconnect();
console.log(`${proofs.length} proof rows: ${uploaded} uploaded, ${skipped} already present, ${problems.length} problems`);
for (const p of problems) console.log(`  - ${p}`);
process.exit(problems.length ? 1 : 0);
