import { handleError, json } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { getSyncStatus, runBackup } from "@/lib/google/sync";
import { writeAudit } from "@/lib/audit";

export const maxDuration = 60;

export async function POST() {
  try {
    const user = await requirePermission("sync:run");
    const result = await runBackup();
    await writeAudit({
      actor: user,
      action: "BACKUP",
      entityType: "GoogleDrive",
      summary: `Manual Drive backup: ${result.message}`,
      after: result,
    });
    const status = result.status === "error" ? 502 : 200;
    return json({ ...result, state: await getSyncStatus() }, status);
  } catch (error) {
    return handleError(error);
  }
}
