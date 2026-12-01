import { describe, expect, it } from "vitest";
import { proofStorageFromEnv, SupabaseProofStorage } from "@/lib/storage/proof-storage";
import { solidPng } from "@/lib/storage/solid-png";
import { isLocalUrl } from "./local-only";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

describe("proof storage configuration", () => {
  it("defaults to local storage and requires Supabase settings when selected", () => {
    expect(proofStorageFromEnv({}).constructor.name).toBe("LocalProofStorage");
    // On Vercel the local disk is not durable: an unset backend means Supabase.
    expect(() => proofStorageFromEnv({ VERCEL: "1" })).toThrow(/SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY/);
    expect(() => proofStorageFromEnv({ PROOF_STORAGE: "supabase" })).toThrow(/SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY/);
    expect(
      proofStorageFromEnv({ PROOF_STORAGE: "supabase", SUPABASE_URL: "http://x", SUPABASE_SERVICE_ROLE_KEY: "k" }),
    ).toBeInstanceOf(SupabaseProofStorage);
  });
});

// Only ever against a local Supabase stack: these tests write and delete objects.
describe.skipIf(!url || !key || !isLocalUrl(url))("SupabaseProofStorage (local Supabase)", () => {
  const storage = new SupabaseProofStorage(url!, key!, process.env.SUPABASE_PROOF_BUCKET || "payment-proofs");
  const fresh = () => `vitest/${crypto.randomUUID().replace(/-/g, "")}.png`;

  it("stores, reads, and removes a file", async () => {
    const storageKey = fresh();
    const png = solidPng(4, 4);
    await storage.put(storageKey, png);
    expect((await storage.get(storageKey))?.equals(png)).toBe(true);
    await expect(storage.put(storageKey, png)).rejects.toThrow();
    await storage.remove(storageKey);
    expect(await storage.get(storageKey)).toBeNull();
    await expect(storage.remove(storageKey)).resolves.toBeUndefined();
    expect(await storage.createDownloadUrl(storageKey, 60)).toBeNull();
  });

  it("accepts a browser-style PUT to a signed upload URL and signs downloads", async () => {
    const storageKey = fresh();
    const png = solidPng(4, 4);
    const signedUrl = await storage.createUploadUrl(storageKey);
    const put = await fetch(signedUrl, {
      method: "PUT",
      headers: { "content-type": "image/png", "x-upsert": "false" },
      body: new Blob([new Uint8Array(png)]),
    });
    expect(put.ok).toBe(true);
    const replay = await fetch(signedUrl, {
      method: "PUT",
      headers: { "content-type": "image/png", "x-upsert": "false" },
      body: new Blob([new Uint8Array(png)]),
    });
    expect(replay.ok).toBe(false);
    const downloadUrl = await storage.createDownloadUrl(storageKey, 60);
    const download = await fetch(downloadUrl!);
    expect(Buffer.from(await download.arrayBuffer()).equals(png)).toBe(true);
    await storage.remove(storageKey);
  });

  it("rejects unsafe keys before calling Supabase", async () => {
    await expect(storage.get("../etc/passwd.png")).rejects.toThrow("Invalid proof path");
    await expect(storage.put("a/b.gif", Buffer.from("x"))).rejects.toThrow("Invalid proof path");
  });
});
