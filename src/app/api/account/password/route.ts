import { handleError, json } from "@/lib/http";
import { createSession, requireUser } from "@/lib/session";
import { changeOwnPassword } from "@/lib/services/users";

// POST /api/account/password { currentPassword, newPassword } -> { ok: true }
// Allowed while a password change is pending. Ends every other session and re-issues
// this device's cookie with the new session version.
export async function POST(request: Request) {
  try {
    const user = await requireUser({ allowPasswordChange: true });
    const { sessionVersion } = await changeOwnPassword(user, await request.json());
    await createSession({ id: user.id, sessionVersion });
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
