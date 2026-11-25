import fs from "node:fs/promises";
import path from "node:path";

export interface ProofStorage {
  put(storageKey: string, bytes: Buffer): Promise<void>;
  get(storageKey: string): Promise<Buffer | null>;
  remove(storageKey: string): Promise<void>;
}

const KEY_PATTERN = /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\.(png|jpg|webp|pdf)$/;

export function proofStorageRoot(): string {
  return process.env.PROOF_STORAGE_DIR?.trim() || path.join(process.cwd(), "data", "proofs");
}

export function assertStorageKey(storageKey: string): string {
  if (!KEY_PATTERN.test(storageKey) || storageKey.includes("..")) {
    throw new Error("Invalid proof path");
  }
  return storageKey;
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

let singleton: ProofStorage | null = null;

export function getProofStorage(): ProofStorage {
  if (!singleton) singleton = new LocalProofStorage();
  return singleton;
}

export function setProofStorage(storage: ProofStorage | null) {
  singleton = storage;
}
