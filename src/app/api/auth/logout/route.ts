import { json, handleError } from "@/lib/http";
import { clearSession, getSession } from "@/lib/session";
import { writeAudit } from "@/lib/audit";

export async function POST() {
  try {
    const user = await getSession();
    if (user) {
      await writeAudit({
        actor: user,
        action: "LOGOUT",
        entityType: "User",
        entityId: user.id,
        summary: `${user.email} signed out`,
      });
    }
    await clearSession();
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
