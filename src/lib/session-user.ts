import type { Prisma } from "@prisma/client";
import { effectivePermissions, SUPER_ADMIN_ROLE_KEY, type Action } from "@/lib/permissions";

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
