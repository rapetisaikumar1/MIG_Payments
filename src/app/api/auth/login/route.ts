import { json, handleError } from "@/lib/http";
import { authenticate, recordLogin } from "@/lib/services/users";
import { createSession } from "@/lib/session";
import { assertLoginAllowed, clearLoginFailures, LoginRateLimitError, recordLoginFailure } from "@/lib/auth-rate";
import { ValidationError } from "@/lib/errors";

// POST /api/auth/login { email, password } -> { ok: true, user: { name, roleName } }
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { email?: string; password?: string };
    const email = body.email?.trim().toLowerCase() ?? "";
    const password = body.password ?? "";
    if (!email || !password) throw new ValidationError("Enter your email and password");
    const key = `${email}`;
    try {
      await assertLoginAllowed(key);
    } catch (error) {
      // Only the rate-limit message is shown as a validation error; a database
      // failure falls through to handleError's generic 500.
      if (!(error instanceof LoginRateLimitError)) throw error;
      throw new ValidationError(error.message);
    }
    // Missing and inactive accounts get the same answer as a wrong password.
    const user = await authenticate(email, password);
    if (!user) {
      await recordLoginFailure(key);
      throw new ValidationError("Email or password is incorrect");
    }
    await clearLoginFailures(key);
    await createSession(user);
    await recordLogin(user);
    return json({ ok: true, user: { name: user.name, roleName: user.roleName }, mustChangePassword: user.mustChangePassword });
  } catch (error) {
    return handleError(error);
  }
}
