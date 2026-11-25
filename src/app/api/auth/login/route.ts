import { json, handleError } from "@/lib/http";
import { authenticate } from "@/lib/services/users";
import { createSession } from "@/lib/session";
import { assertLoginAllowed, clearLoginFailures, recordLoginFailure } from "@/lib/auth-rate";
import { writeAudit } from "@/lib/audit";
import { ValidationError } from "@/lib/errors";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { email?: string; password?: string };
    const email = body.email?.trim().toLowerCase() ?? "";
    const password = body.password ?? "";
    if (!email || !password) throw new ValidationError("Enter your email and password");
    const key = `${email}`;
    try {
      assertLoginAllowed(key);
    } catch (error) {
      throw new ValidationError(error instanceof Error ? error.message : "Too many attempts");
    }
    const user = await authenticate(email, password);
    if (!user) {
      recordLoginFailure(key);
      throw new ValidationError("Email or password is incorrect");
    }
    clearLoginFailures(key);
    await createSession(user);
    await writeAudit({
      actor: user,
      action: "LOGIN",
      entityType: "User",
      entityId: user.id,
      summary: `${user.email} signed in`,
    });
    return json({ ok: true, user: { name: user.name, role: user.role } });
  } catch (error) {
    return handleError(error);
  }
}
