import type { Prisma } from "@prisma/client";
import { assertCan, effectivePermissions, SUPER_ADMIN_ROLE_KEY, type Action } from "@/lib/permissions";

/** The signed-in user as every permission check sees it. Loaded fresh on each request. */
export type SessionUser = {
  id: string;
  email: string;
  name: string;
  roleId: string;
  roleKey: string | null;
  roleName: string;
  isSuperAdmin: boolean;
  /** Effective permissions: Super Admin always has every permission. */
  permissions: Action[];
  mustChangePassword: boolean;
};

/** One query: the user row plus the role it points at. */
export const sessionUserSelect = {
  id: true,
  email: true,
  name: true,
  active: true,
  sessionVersion: true,
  mustChangePassword: true,
  roleId: true,
  role: { select: { id: true, key: true, name: true, permissions: true } },
} satisfies Prisma.UserSelect;

export type SessionUserRow = Prisma.UserGetPayload<{ select: typeof sessionUserSelect }>;

export function toSessionUser(user: SessionUserRow): SessionUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    roleId: user.roleId,
    roleKey: user.role.key,
    roleName: user.role.name,
    isSuperAdmin: user.role.key === SUPER_ADMIN_ROLE_KEY,
    permissions: effectivePermissions(user.role),
    mustChangePassword: user.mustChangePassword,
  };
}

/**
 * Lets a page start loading its data before its session check has finished: each database
 * round trip is slow, so the check and the load should overlap instead of running one after
 * the other. Await the check first and the returned promise after it. If the check redirects
 * or throws, the load is simply never used, and its own error, if any, is ignored instead of
 * becoming an unhandled rejection. Only for loads that don't depend on who is signed in.
 */
export function loadEarly<T>(load: Promise<T>): Promise<T> {
  load.catch(() => {});
  return load;
}

/** A signed-in user, or a page's session check still in progress (see loadAs). */
export type ActorInput = SessionUser | Promise<SessionUser>;

/**
 * Checks `action` and runs `load`, returning the actor and the result. Given a user, it checks
 * first and then loads. Given a page's pending session check, it loads while the check runs
 * and hands the data back only once the check has passed and the permission is held; when
 * the check fails its error (a redirect) wins and the data is dropped.
 */
export async function loadAs<T>(
  actor: ActorInput,
  action: Action,
  load: () => Promise<T>,
): Promise<[SessionUser, T]> {
  if (!(actor instanceof Promise)) {
    assertCan(actor, action);
    return [actor, await load()];
  }
  // A synchronous throw from load() becomes a rejection here, reported only after the check.
  const loading = loadEarly(new Promise<T>((resolve) => resolve(load())));
  const user = await actor;
  assertCan(user, action);
  return [user, await loading];
}
