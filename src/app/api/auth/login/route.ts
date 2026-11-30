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
    // The rate-limit check and the password check run side by side (they are independent
    // database reads); a locked-out sign-in is still refused whatever the password was.
    const [limit, auth] = await Promise.allSettled([assertLoginAllowed(key), authenticate(email, password)]);
    if (limit.status === "rejected") {
      // Only the rate-limit message is shown as a validation error; a database
      // failure falls through to handleError's generic 500.
      if (!(limit.reason instanceof LoginRateLimitError)) throw limit.reason;
      throw new ValidationError(limit.reason.message);
    }
    if (auth.status === "rejected") throw auth.reason;
    // Missing and inactive accounts get the same answer as a wrong password.
    const user = auth.value;
    if (!user) {
      await recordLoginFailure(key);
      throw new ValidationError("Email or password is incorrect");
    }
    await Promise.all([clearLoginFailures(key), recordLogin(user)]);
    await createSession(user);
    return json({ ok: true, user: { name: user.name, roleName: user.roleName }, mustChangePassword: user.mustChangePassword });
  } catch (error) {
    return handleError(error);
  }
}
