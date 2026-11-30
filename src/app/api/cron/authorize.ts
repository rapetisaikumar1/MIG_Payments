import { createHash, timingSafeEqual } from "node:crypto";
import { json } from "@/lib/http";

// Compares SHA-256 digests so the comparison is constant-time and length-independent.
export function timingSafeEqualStrings(a: string, b: string): boolean {
  const digestA = createHash("sha256").update(a).digest();
  const digestB = createHash("sha256").update(b).digest();
  return timingSafeEqual(digestA, digestB);
}

// Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. Returns a response when denied.
export function authorizeCron(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return json({ error: "CRON_SECRET is not configured" }, 503);
  const header = request.headers.get("authorization") ?? "";
  if (!timingSafeEqualStrings(header, `Bearer ${secret}`)) {
    return json({ error: "Unauthorized" }, 401);
  }
  return null;
}
