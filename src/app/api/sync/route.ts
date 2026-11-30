import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { getSyncStatus, runFullSync } from "@/lib/google/sync";
import { writeAudit } from "@/lib/audit";

export const maxDuration = 60;

export async function GET() {
  try {
    await requirePermission("sync:run");
    return json(await getSyncStatus());
  } catch (error) {
    return handleError(error);
  }
}

export async function POST() {
  try {
    const user = await requirePermission("sync:run");
    const result = await runFullSync();
    await writeAudit({
      actor: user,
      action: "SYNC",
      entityType: "GoogleSync",
      summary: `Manual spreadsheet sync: ${result.message}`,
      after: result,
    });
    const status = result.status === "ok" ? 200 : result.status === "disabled" || result.status === "invalid" ? 200 : 502;
    return json({ ...result, state: await getSyncStatus() }, status);
  } catch (error) {
    return handleError(error);
  }
}
