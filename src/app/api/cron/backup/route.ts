import { json } from "@/lib/http";
import { runBackup } from "@/lib/google/sync";

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return json({ error: "CRON_SECRET is not configured" }, 503);
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return json({ error: "Unauthorized" }, 401);
  }
  const result = await runBackup();
  return json(result, result.status === "error" ? 502 : 200);
}
