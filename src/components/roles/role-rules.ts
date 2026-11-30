import type { SessionUser } from "@/lib/session-user";
import { can, holdsAll, type Action } from "@/lib/permissions";

type RoleLike = {
  id: string;
  isSystem: boolean;
  isSuperAdmin: boolean;
  userCount: number;
  permissions: readonly Action[];
  canEdit: boolean;
};

/**
 * Human explanation of why `actor` can't edit `role` (mirrors editBlocker in
 * src/lib/services/roles.ts, which stays the source of truth), or null.
 */
export function roleEditBlocker(actor: SessionUser, role: RoleLike): string | null {
  if (role.canEdit) return null;
  if (!can(actor, "role:manage")) return "You can view roles but not change them.";
  if (role.isSuperAdmin) return "Only a Super Admin can change the Super Admin role.";
  if (role.id === actor.roleId) return "You can't change the role you hold yourself. Ask another administrator.";
  if (!holdsAll(actor, role.permissions)) {
    return "This role has permissions you don't have, so you can't change it.";
  }
  return "You can't change this role.";
}

/** Why the role can't be deleted right now, or null when it can. */
export function roleDeleteBlocker(actor: SessionUser, role: RoleLike): string | null {
  if (role.isSystem || role.isSuperAdmin) return "System roles can't be deleted.";
  if (role.userCount > 0) {
    return `Assigned to ${role.userCount} ${role.userCount === 1 ? "user" : "users"}. Move ${role.userCount === 1 ? "them" : "them all"} to another role first.`;
  }
  return roleEditBlocker(actor, role);
}
