import { json, handleError } from "@/lib/http";
import { authenticate, findLoginAccount, recordLogin } from "@/lib/services/users";
import { createSession, loadEarly } from "@/lib/session";
import {
  clientAddress,
  loginLimits,
  LoginRateLimitError,
  releaseLoginAttempt,
  reserveLoginAttempt,
} from "@/lib/auth-rate";
import { ValidationError } from "@/lib/errors";

// POST /api/auth/login { email, password } -> { ok: true, user: { name, roleName } }
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { email?: unknown; password?: unknown } | null;
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    if (!email || !password) throw new ValidationError("Enter your email and password");
    // No account has a longer email or password; the email also becomes a rate-limit key.
    if (email.length > 160 || password.length > 200) throw new ValidationError("Email or password is incorrect");
    // The attempt is counted before the password is checked, so parallel requests cannot
    // slip past the limit. A locked-out sign-in is refused whatever the password was.
    const limits = loginLimits(email, clientAddress(request));
    // The account lookup (a read) runs alongside the reservation to save a round trip; the
    // password is still checked only once the attempt has been counted, and not at all when
    // the limit is hit.
    const account = loadEarly(findLoginAccount(email));
    try {
      await reserveLoginAttempt(limits);
    } catch (error) {
      // Only the rate-limit message is shown as a validation error; a database
      // failure falls through to handleError's generic 500.
      if (error instanceof LoginRateLimitError) throw new ValidationError(error.message);
      throw error;
    }
    // Missing and inactive accounts get the same answer as a wrong password.
    const user = await authenticate(email, password, account);
    if (!user) throw new ValidationError("Email or password is incorrect");
    await Promise.all([releaseLoginAttempt(limits), recordLogin(user)]);
    await createSession(user);
    return json({ ok: true, user: { name: user.name, roleName: user.roleName }, mustChangePassword: user.mustChangePassword });
  } catch (error) {
    return handleError(error);
  }
}
