import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { EXPIRED_LOGIN_PATH, SESSION_COOKIE, sessionMaxAgeSeconds, signSessionToken, verifySessionToken } from "@/lib/jwt";
import { ForbiddenError, UnauthorizedError } from "@/lib/errors";
import { ACCOUNT_PATH, assertCan, can, homePathFor, type Action } from "@/lib/permissions";
import { sessionUserSelect, toSessionUser, type SessionUser } from "@/lib/session-user";

export type { SessionUser } from "@/lib/session-user";
export { loadEarly } from "@/lib/session-user";

export const PASSWORD_CHANGE_REQUIRED_MESSAGE = "Change your password to continue";

export async function createSession(user: { id: string; sessionVersion: number }): Promise<void> {
  const token = await signSessionToken({ id: user.id, sessionVersion: user.sessionVersion });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: sessionMaxAgeSeconds(),
  });
}

export async function clearSession(): Promise<void> {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

// cache() dedupes the DB lookup between the layout and page of one RSC render.
// Outside a render (route handlers, tests) it calls through uncached.
export const getSession = cache(async function getSession(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const payload = await verifySessionToken(token);
  if (!payload) return null;
  const user = await prisma.user.findUnique({ where: { id: payload.id }, select: sessionUserSelect });
  // Deactivated users and tokens from before a logout / password change / role change
  // (sessionVersion bumped) are treated as signed out.
  if (!user || !user.active || user.sessionVersion !== payload.sessionVersion) return null;
  return toSessionUser(user);
});

type PasswordGate = { allowPasswordChange?: boolean };

/**
 * For pages: layouts are not re-run on every client navigation, so each page re-checks.
 * Users who must change their password are sent to the account page first.
 */
export async function requirePageUser(options: PasswordGate = {}): Promise<SessionUser> {
  const user = await getSession();
  if (!user) redirect(EXPIRED_LOGIN_PATH);
  if (user.mustChangePassword && !options.allowPasswordChange) redirect(ACCOUNT_PATH);
  return user;
}

/** For pages that need a permission: users without it go to the first page they may open. */
export async function requirePagePermission(action: Action): Promise<SessionUser> {
  const user = await requirePageUser();
  if (!can(user, action)) redirect(homePathFor(user));
  return user;
}

/**
 * For API routes. While a password change is pending, only the password-change and
 * logout endpoints work (they pass allowPasswordChange / use getSession directly).
 */
export async function requireUser(options: PasswordGate = {}): Promise<SessionUser> {
  const user = await getSession();
  if (!user) throw new UnauthorizedError();
  if (user.mustChangePassword && !options.allowPasswordChange) {
    throw new ForbiddenError(PASSWORD_CHANGE_REQUIRED_MESSAGE);
  }
  return user;
}

export async function requirePermission(action: Action): Promise<SessionUser> {
  const user = await requireUser();
  assertCan(user, action);
  return user;
}
