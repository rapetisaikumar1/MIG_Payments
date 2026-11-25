import { json } from "@/lib/http";
import { processQueue, runFullSync } from "@/lib/google/sync";

function authorize(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return json({ error: "CRON_SECRET is not configured" }, 503);
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return json({ error: "Unauthorized" }, 401);
  }
  return null;
}

export async function POST(request: Request) {
  const denied = authorize(request);
  if (denied) return denied;
  await processQueue();
  const result = await runFullSync();
  return json(result, result.status === "error" ? 502 : 200);
}
