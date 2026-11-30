import { json } from "@/lib/http";
import { pruneExpiredLoginAttempts } from "@/lib/auth-rate";
import { processQueue, runFullSync } from "@/lib/google/sync";
import { authorizeCron } from "../authorize";

export const maxDuration = 60;

async function handle(request: Request) {
  const denied = authorizeCron(request);
  if (denied) return denied;
  await pruneExpiredLoginAttempts().catch((error) => console.error("Could not prune login attempts", error));
  await processQueue();
  const result = await runFullSync();
  return json(result, result.status === "error" ? 502 : 200);
}

// Vercel Cron issues GET; POST is kept for manual/external triggers.
export const GET = handle;
export const POST = handle;
