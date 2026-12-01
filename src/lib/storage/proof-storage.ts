import fs from "node:fs/promises";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface ProofStorage {
  put(storageKey: string, bytes: Buffer): Promise<void>;
  get(storageKey: string): Promise<Buffer | null>;
  remove(storageKey: string): Promise<void>;
  /** Backends that support direct browser uploads return a short-lived upload URL. */
  createUploadUrl?(storageKey: string): Promise<string>;
  /** Backends that can hand the browser a short-lived download URL; null when the object is missing. */
  createDownloadUrl?(storageKey: string, expiresInSeconds: number): Promise<string | null>;
}

const KEY_PATTERN = /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\.(png|jpg|webp|pdf)$/;

const CONTENT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  pdf: "application/pdf",
};

export function proofStorageRoot(): string {
  return process.env.PROOF_STORAGE_DIR?.trim() || path.join(process.cwd(), "data", "proofs");
}

export function assertStorageKey(storageKey: string): string {
  if (!KEY_PATTERN.test(storageKey) || storageKey.includes("..")) {
    throw new Error("Invalid proof path");
  }
  return storageKey;
}

export function contentTypeForKey(storageKey: string): string {
  const extension = assertStorageKey(storageKey).split(".").pop() ?? "";
  return CONTENT_TYPES[extension] ?? "application/octet-stream";
}

function resolveKey(root: string, storageKey: string): string {
  const safe = assertStorageKey(storageKey);
  const full = path.resolve(root, safe);
  const rootResolved = path.resolve(root);
  if (!full.startsWith(rootResolved + path.sep)) {
    throw new Error("Invalid proof path");
  }
  return full;
}

export class LocalProofStorage implements ProofStorage {
  constructor(private readonly root = proofStorageRoot()) {}

  async put(storageKey: string, bytes: Buffer): Promise<void> {
    const full = resolveKey(this.root, storageKey);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, bytes);
  }

  async get(storageKey: string): Promise<Buffer | null> {
    try {
      return await fs.readFile(resolveKey(this.root, storageKey));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async remove(storageKey: string): Promise<void> {
    await fs.rm(resolveKey(this.root, storageKey), { force: true });
  }
}

function isMissingObject(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  // Storage answers a missing object with code "NoSuchKey" (HTTP 400, statusCode "404").
  // A missing bucket is a configuration error and must not look like a missing file.
  return e?.code === "NoSuchKey" || (e?.code === undefined && e?.message === "Object not found");
}

/** Supabase Storage backend. Server-only: it uses the service-role key. */
export class SupabaseProofStorage implements ProofStorage {
  private client: SupabaseClient | null = null;

  constructor(
    private readonly url: string,
    private readonly serviceRoleKey: string,
    private readonly bucket = "payment-proofs",
  ) {}

  private objects() {
    if (!this.client) {
      this.client = createClient(this.url, this.serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
    }
    return this.client.storage.from(this.bucket);
  }

  async put(storageKey: string, bytes: Buffer): Promise<void> {
    const key = assertStorageKey(storageKey);
    const { error } = await this.objects().upload(key, bytes, {
      contentType: contentTypeForKey(key),
      upsert: false,
    });
    if (error) throw error;
  }

  async get(storageKey: string): Promise<Buffer | null> {
    const key = assertStorageKey(storageKey);
    const { data, error } = await this.objects().download(key);
    if (error) {
      if (isMissingObject(error)) return null;
      throw error;
    }
    return Buffer.from(await data.arrayBuffer());
  }

  async remove(storageKey: string): Promise<void> {
    const key = assertStorageKey(storageKey);
    // Removing a missing object is not an error, so this is idempotent.
    const { error } = await this.objects().remove([key]);
    if (error) throw error;
  }

  async createUploadUrl(storageKey: string): Promise<string> {
    const key = assertStorageKey(storageKey);
    const { data, error } = await this.objects().createSignedUploadUrl(key);
    if (error) throw error;
    return data.signedUrl;
  }

  async createDownloadUrl(storageKey: string, expiresInSeconds: number): Promise<string | null> {
    const key = assertStorageKey(storageKey);
    const { data, error } = await this.objects().createSignedUrl(key, expiresInSeconds);
    if (error) {
      if (isMissingObject(error)) return null;
      throw error;
    }
    return data.signedUrl;
  }
}

export function proofStorageFromEnv(env: Record<string, string | undefined> = process.env): ProofStorage {
  // Serverless disks are ephemeral, so on Vercel an unset PROOF_STORAGE means Supabase.
  const backend = env.PROOF_STORAGE?.trim().toLowerCase() || (env.VERCEL ? "supabase" : "local");
  if (backend === "local") return new LocalProofStorage();
  if (backend === "supabase") {
    const url = env.SUPABASE_URL?.trim();
    const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    if (!url || !key) {
      throw new Error("PROOF_STORAGE=supabase requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to be set");
    }
    return new SupabaseProofStorage(url, key, env.SUPABASE_PROOF_BUCKET?.trim() || "payment-proofs");
  }
  throw new Error(`PROOF_STORAGE must be "local" or "supabase" (got "${backend}")`);
}

let singleton: ProofStorage | null = null;

export function getProofStorage(): ProofStorage {
  if (!singleton) singleton = proofStorageFromEnv();
  return singleton;
}

export function setProofStorage(storage: ProofStorage | null) {
  singleton = storage;
}
