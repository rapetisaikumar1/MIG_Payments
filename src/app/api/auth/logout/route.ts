import { json, handleError } from "@/lib/http";
import { clearSession, getSession } from "@/lib/session";
import { endSessions } from "@/lib/services/users";

// Works while a password change is pending (uses getSession, not requireUser).
export async function POST() {
  try {
    const user = await getSession();
    if (user) await endSessions(user);
    await clearSession();
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
