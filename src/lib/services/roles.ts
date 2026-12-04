import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  ALL_ACTIONS,
  assertCan,
  can,
  effectivePermissions,
  holdsAll,
  normalizePermissions,
  SUPER_ADMIN_ROLE_KEY,
  SYSTEM_ROLE_KEYS,
  type Action,
} from "@/lib/permissions";
import { loadAs, type ActorInput, type SessionUser } from "@/lib/session-user";
import { roleCreateSchema, roleUpdateSchema } from "@/lib/validators";
import { writeAudit } from "@/lib/audit";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { ROLE_NAME_TAKEN_MESSAGE, toFriendlyDbError, withFriendlyDbErrors } from "@/lib/db-errors";
import { canAssignRole } from "@/lib/services/users";

const roleSelect = {
  id: true,
  key: true,
  name: true,
  description: true,
  permissions: true,
  isSystem: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { users: true } },
} satisfies Prisma.RoleSelect;

type RoleRow = Prisma.RoleGetPayload<{ select: typeof roleSelect }>;

export type RoleView = {
  id: string;
  key: string | null;
  name: string;
  description: string;
  /** Effective permissions in catalog order (Super Admin: every permission). */
  permissions: Action[];
  isSystem: boolean;
  isSuperAdmin: boolean;
  /** Number of users (active or not) holding this role. */
  userCount: number;
  createdAt: string;
  updatedAt: string;
  /** The signed-in user may change this role's name/description (and permissions unless Super Admin). */
  canEdit: boolean;
  /** The signed-in user may delete this role right now (custom role, no users). */
  canDelete: boolean;
};

export type AssignableRole = Pick<RoleView, "id" | "key" | "name" | "description" | "permissions" | "isSystem" | "isSuperAdmin">;

function isSuperAdminRole(role: { key: string | null }) {
  return role.key === SUPER_ADMIN_ROLE_KEY;
}

/** Why `actor` may not edit/delete `role`, or null when they may. */
function editBlocker(actor: SessionUser, role: { id: string; key: string | null; permissions: readonly string[] }): string | null {
  if (!can(actor, "role:manage")) return "You do not have permission to do that";
  if (isSuperAdminRole(role)) {
    return actor.isSuperAdmin ? null : "Only a Super Admin can change the Super Admin role";
  }
  if (actor.isSuperAdmin) return null;
  if (role.id === actor.roleId) return "You cannot change the role you hold";
  if (!holdsAll(actor, effectivePermissions(role))) {
    return "You cannot change a role that has permissions you do not have";
  }
  return null;
}

function toRoleView(actor: SessionUser, role: RoleRow): RoleView {
  const canEdit = editBlocker(actor, role) === null;
  return {
    id: role.id,
    key: role.key,
    name: role.name,
    description: role.description,
    permissions: effectivePermissions(role),
    isSystem: role.isSystem,
    isSuperAdmin: isSuperAdminRole(role),
    userCount: role._count.users,
    createdAt: role.createdAt.toISOString(),
    updatedAt: role.updatedAt.toISOString(),
    canEdit,
    canDelete: canEdit && !role.isSystem && role._count.users === 0,
  };
}

function sortRoles<T extends { key: string | null; name: string }>(roles: T[]): T[] {
  const rank = (role: T) => {
    const index = (SYSTEM_ROLE_KEYS as readonly (string | null)[]).indexOf(role.key);
    return index === -1 ? SYSTEM_ROLE_KEYS.length : index;
  };
  return [...roles].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

function assertGrantable(actor: SessionUser, permissions: readonly Action[]) {
  if (actor.isSuperAdmin) return;
  const lacking = permissions.filter((action) => !actor.permissions.includes(action));
  if (lacking.length) {
    throw new ForbiddenError(`You can only grant permissions you have yourself (not: ${lacking.join(", ")})`);
  }
}

/** `equals` + `mode: "insensitive"` runs as ILIKE: escape `%`/`_` so they match literally. */
function literal(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

async function assertNameFree(name: string, exceptRoleId?: string) {
  const clash = await prisma.role.findFirst({
    where: { name: { equals: literal(name), mode: "insensitive" }, ...(exceptRoleId ? { NOT: { id: exceptRoleId } } : {}) },
    select: { id: true },
  });
  if (clash) throw new ValidationError(ROLE_NAME_TAKEN_MESSAGE);
}

async function loadRole(id: string): Promise<RoleRow> {
  const role = await prisma.role.findUnique({ where: { id }, select: roleSelect });
  if (!role) throw new NotFoundError("Role not found");
  return role;
}

function auditShape(role: { name: string; description: string; permissions: readonly string[] }) {
  return { name: role.name, description: role.description, permissions: [...role.permissions] };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

// Reads accept a page's pending session check as the actor (see loadAs), so the page's
// query runs alongside the check instead of after it.

export async function listRoles(actorInput: ActorInput): Promise<RoleView[]> {
  const [actor, roles] = await loadAs(actorInput, "role:view", () => prisma.role.findMany({ select: roleSelect }));
  return sortRoles(roles).map((role) => toRoleView(actor, role));
}

export async function getRole(actorInput: ActorInput, id: string): Promise<RoleView> {
  const [actor, role] = await loadAs(actorInput, "role:view", () => loadRole(id));
  return toRoleView(actor, role);
}

/** Roles the actor may give to a user (for the user create/edit form). Needs user:manage. */
export async function listAssignableRoles(actorInput: ActorInput): Promise<AssignableRole[]> {
  const [actor, roles] = await loadAs(actorInput, "user:manage", () =>
    prisma.role.findMany({
      select: { id: true, key: true, name: true, description: true, permissions: true, isSystem: true },
    }),
  );
  return sortRoles(roles)
    .filter((role) => canAssignRole(actor, role))
    .map((role) => ({
      id: role.id,
      key: role.key,
      name: role.name,
      description: role.description,
      permissions: effectivePermissions(role),
      isSystem: role.isSystem,
      isSuperAdmin: isSuperAdminRole(role),
    }));
}

// ---------------------------------------------------------------------------
// Writes (role:manage)
// ---------------------------------------------------------------------------

export async function createRole(actor: SessionUser, input: unknown): Promise<RoleView> {
  assertCan(actor, "role:manage");
  const data = roleCreateSchema.parse(input);
  const permissions = normalizePermissions(data.permissions);
  assertGrantable(actor, permissions);
  await assertNameFree(data.name);
  const created = await withFriendlyDbErrors(() =>
    prisma.$transaction(async (tx) => {
      const created = await tx.role.create({
        data: {
          name: data.name,
          description: data.description ?? "",
          permissions,
          createdById: actor.id,
        },
        select: roleSelect,
      });
      await writeAudit(
        {
          actor,
          action: "CREATE",
          entityType: "Role",
          entityId: created.id,
          summary: `Created role ${created.name} with ${permissions.length} permission${permissions.length === 1 ? "" : "s"}`,
          after: auditShape(created),
        },
        tx,
      );
      return created;
    }),
  );
  return toRoleView(actor, created);
}

export async function updateRole(actor: SessionUser, id: string, input: unknown): Promise<RoleView> {
  assertCan(actor, "role:manage");
  const data = roleUpdateSchema.parse(input);
  const existing = await loadRole(id);
  const blocker = editBlocker(actor, existing);
  if (blocker) throw new ForbiddenError(blocker);

  const before = { ...auditShape(existing), permissions: effectivePermissions(existing) };
  let permissions: Action[] | undefined;
  if (data.permissions !== undefined) {
    permissions = normalizePermissions(data.permissions);
    if (isSuperAdminRole(existing)) {
      if (permissions.length !== ALL_ACTIONS.length) {
        throw new ValidationError("The Super Admin role always has every permission");
      }
      permissions = undefined;
    } else {
      assertGrantable(actor, permissions);
    }
  }
  const name = data.name !== undefined && data.name !== existing.name ? data.name : undefined;
  if (name !== undefined && name.toLowerCase() !== existing.name.toLowerCase()) await assertNameFree(name, id);
  const description =
    data.description !== undefined && data.description !== existing.description ? data.description : undefined;
  const added = permissions ? permissions.filter((action) => !before.permissions.includes(action)) : [];
  const removed = permissions ? before.permissions.filter((action) => !permissions.includes(action)) : [];
  const permissionsChanged = added.length > 0 || removed.length > 0;
  if (name === undefined && description === undefined && !permissionsChanged) return toRoleView(actor, existing);

  const updated = await withFriendlyDbErrors(() =>
    prisma.$transaction(async (tx) => {
      const updated = await tx.role.update({
        where: { id },
        data: { name, description, permissions: permissionsChanged ? permissions : undefined },
        select: roleSelect,
      });
      const changes = [
        name !== undefined ? `renamed to ${updated.name}` : null,
        description !== undefined ? "description updated" : null,
        added.length ? `added ${added.join(", ")}` : null,
        removed.length ? `removed ${removed.join(", ")}` : null,
      ].filter(Boolean);
      await writeAudit(
        {
          actor,
          action: "UPDATE",
          entityType: "Role",
          entityId: id,
          summary: `Updated role ${existing.name}: ${changes.join("; ")}`,
          before,
          after: {
            ...auditShape(updated),
            permissions: effectivePermissions(updated),
            addedPermissions: added,
            removedPermissions: removed,
          },
        },
        tx,
      );
      return updated;
    }),
  );
  return toRoleView(actor, updated);
}

function assignedMessage(count: number) {
  return `This role is assigned to ${count} user${count === 1 ? "" : "s"}. Move them to another role first.`;
}

export async function deleteRole(actor: SessionUser, id: string): Promise<{ ok: true }> {
  assertCan(actor, "role:manage");
  const existing = await loadRole(id);
  if (existing.isSystem || existing.key) throw new ValidationError("System roles cannot be deleted");
  const blocker = editBlocker(actor, existing);
  if (blocker) throw new ForbiddenError(blocker);
  if (existing._count.users > 0) throw new ValidationError(assignedMessage(existing._count.users));
  try {
    await prisma.$transaction(async (tx) => {
      await tx.role.delete({ where: { id } });
      await writeAudit(
        {
          actor,
          action: "DELETE",
          entityType: "Role",
          entityId: id,
          summary: `Deleted role ${existing.name}`,
          before: auditShape(existing),
        },
        tx,
      );
    });
  } catch (error) {
    // Someone was given the role between the check and the delete (FK RESTRICT).
    const count = await prisma.user.count({ where: { roleId: id } });
    if (count > 0) throw new ValidationError(assignedMessage(count));
    throw toFriendlyDbError(error);
  }
  return { ok: true };
}
