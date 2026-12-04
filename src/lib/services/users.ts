import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  assertCan,
  can,
  effectivePermissions,
  holdsAll,
  SUPER_ADMIN_ROLE_KEY,
  type Action,
} from "@/lib/permissions";
import { loadAs, type ActorInput, type SessionUser } from "@/lib/session-user";
import {
  adminPasswordResetSchema,
  passwordChangeSchema,
  userCreateSchema,
  userListQuerySchema,
  userUpdateSchema,
} from "@/lib/validators";
import { writeAudit } from "@/lib/audit";
import { searchTerm } from "@/lib/queries";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { EMAIL_TAKEN_MESSAGE, LAST_SUPER_ADMIN_MESSAGE, withFriendlyDbErrors } from "@/lib/db-errors";
import { LoginRateLimitError, releaseLoginAttempt, reserveLoginAttempt, type LoginLimit } from "@/lib/auth-rate";

const BCRYPT_ROUNDS = 12;

// Valid cost-12 hash of a random value nobody knows. authenticate() compares against it
// when the account is missing or inactive so response time does not reveal which emails exist.
const DUMMY_PASSWORD_HASH = "$2b$12$IzzC.770nl.8gNGzrznD4O99ItuOkrmg3NfzqxLZfpfzyEL8hxFne";

type RoleLike = { id: string; key: string | null; name: string; permissions: readonly string[] };

const userViewSelect = {
  id: true,
  name: true,
  email: true,
  active: true,
  lastLoginAt: true,
  mustChangePassword: true,
  createdAt: true,
  updatedAt: true,
  roleId: true,
  role: { select: { id: true, key: true, name: true, permissions: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.UserSelect;

type UserRow = Prisma.UserGetPayload<{ select: typeof userViewSelect }>;

export type UserView = {
  id: string;
  name: string;
  email: string;
  active: boolean;
  lastLoginAt: string | null;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
  role: { id: string; key: string | null; name: string; isSuperAdmin: boolean };
  createdBy: { id: string; name: string } | null;
  /** The signed-in user is looking at their own account. */
  isSelf: boolean;
  /** The signed-in user may edit, reset or deactivate this account (self-limits still apply). */
  canManage: boolean;
};

function isSuperAdminRole(role: { key: string | null }) {
  return role.key === SUPER_ADMIN_ROLE_KEY;
}

function missing(actor: SessionUser, role: RoleLike): Action[] {
  return effectivePermissions(role).filter((action) => !actor.permissions.includes(action));
}

/**
 * Whether `actor` may edit, reset or deactivate a user holding `targetRole`. Only a Super
 * Admin manages Super Admins; anyone else only manages users whose role grants nothing
 * beyond the actor's own permissions.
 */
export function canManageUserWithRole(actor: SessionUser, targetRole: RoleLike): boolean {
  if (!can(actor, "user:manage")) return false;
  if (isSuperAdminRole(targetRole)) return actor.isSuperAdmin;
  if (actor.isSuperAdmin) return true;
  return holdsAll(actor, effectivePermissions(targetRole));
}

/** Same rule for assigning a role to someone: never hand out more than you hold. */
export function canAssignRole(actor: SessionUser, role: RoleLike): boolean {
  return canManageUserWithRole(actor, role);
}

function assertCanManageUser(actor: SessionUser, target: { role: RoleLike }) {
  assertCan(actor, "user:manage");
  if (canManageUserWithRole(actor, target.role)) return;
  if (isSuperAdminRole(target.role)) {
    throw new ForbiddenError("Only a Super Admin can change a Super Admin's account");
  }
  throw new ForbiddenError("You can only manage users whose role has no permissions beyond your own");
}

function assertCanAssignRole(actor: SessionUser, role: RoleLike) {
  if (canAssignRole(actor, role)) return;
  if (isSuperAdminRole(role)) throw new ForbiddenError("Only a Super Admin can assign the Super Admin role");
  throw new ForbiddenError(
    `You cannot assign the ${role.name} role because it has permissions you do not have (${missing(actor, role).join(", ")})`,
  );
}

function toUserView(actor: SessionUser, user: UserRow): UserView {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    active: user.active,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    mustChangePassword: user.mustChangePassword,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    role: { id: user.role.id, key: user.role.key, name: user.role.name, isSuperAdmin: isSuperAdminRole(user.role) },
    createdBy: user.createdBy,
    isSelf: user.id === actor.id,
    canManage: canManageUserWithRole(actor, user.role),
  };
}

async function findRole(roleId: string) {
  const role = await prisma.role.findUnique({
    where: { id: roleId },
    select: { id: true, key: true, name: true, permissions: true },
  });
  if (!role) throw new ValidationError("Choose a valid role");
  return role;
}

async function otherActiveSuperAdmins(excludeUserId: string, db: Prisma.TransactionClient = prisma) {
  return db.user.count({
    where: { active: true, role: { key: SUPER_ADMIN_ROLE_KEY }, NOT: { id: excludeUserId } },
  });
}

async function assertEmailFree(email: string, exceptUserId?: string) {
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing && existing.id !== exceptUserId) throw new ValidationError(EMAIL_TAKEN_MESSAGE);
}

const TEMP_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

/** A random 16-character password that satisfies the password rules (letter + digit). */
export function generateTemporaryPassword(): string {
  for (;;) {
    let value = "";
    for (let i = 0; i < 16; i += 1) value += TEMP_PASSWORD_ALPHABET[randomInt(TEMP_PASSWORD_ALPHABET.length)];
    if (/[A-Za-z]/.test(value) && /[0-9]/.test(value)) return value;
  }
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

// Reads accept a page's pending session check as the actor (see loadAs), so the page's
// query runs alongside the check instead of after it.

export async function listUsers(actorInput: ActorInput, query: unknown = {}): Promise<UserView[]> {
  // async: a bad query becomes a rejection that loadAs reports only after the permission check.
  const [actor, users] = await loadAs(actorInput, "user:view", async () => {
    const filters = userListQuerySchema.parse(query);
    const where: Prisma.UserWhereInput = {};
    const q = searchTerm(filters.q);
    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ];
    }
    if (filters.roleId) where.roleId = filters.roleId;
    if (filters.status === "active") where.active = true;
    if (filters.status === "inactive") where.active = false;
    return prisma.user.findMany({
      where,
      orderBy: [{ active: "desc" }, { name: "asc" }],
      select: userViewSelect,
    });
  });
  return users.map((user) => toUserView(actor, user));
}

export async function getUser(actorInput: ActorInput, id: string): Promise<UserView> {
  const [actor, user] = await loadAs(actorInput, "user:view", () =>
    prisma.user.findUnique({ where: { id }, select: userViewSelect }),
  );
  if (!user) throw new NotFoundError("User not found");
  return toUserView(actor, user);
}

// ---------------------------------------------------------------------------
// Writes (user:manage)
// ---------------------------------------------------------------------------

export async function createUser(actor: SessionUser, input: unknown): Promise<UserView> {
  assertCan(actor, "user:manage");
  const data = userCreateSchema.parse(input);
  const role = await findRole(data.roleId);
  assertCanAssignRole(actor, role);
  await assertEmailFree(data.email);
  const passwordHash = await bcrypt.hash(data.password, BCRYPT_ROUNDS);
  const created = await withFriendlyDbErrors(() =>
    prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name: data.name,
          email: data.email,
          roleId: role.id,
          passwordHash,
          mustChangePassword: data.mustChangePassword ?? true,
          createdById: actor.id,
        },
        select: userViewSelect,
      });
      await writeAudit(
        {
          actor,
          action: "CREATE",
          entityType: "User",
          entityId: created.id,
          summary: `Created ${created.email} as ${role.name}`,
          after: { name: created.name, email: created.email, role: role.name, active: created.active },
        },
        tx,
      );
      return created;
    }),
  );
  return toUserView(actor, created);
}

export async function updateUser(actor: SessionUser, id: string, input: unknown): Promise<UserView> {
  assertCan(actor, "user:manage");
  const data = userUpdateSchema.parse(input);
  const existing = await prisma.user.findUnique({ where: { id }, select: userViewSelect });
  if (!existing) throw new NotFoundError("User not found");
  assertCanManageUser(actor, existing);
  const isSelf = actor.id === id;

  const roleChanged = data.roleId !== undefined && data.roleId !== existing.roleId;
  let nextRole: RoleLike = existing.role;
  if (roleChanged) {
    if (isSelf) throw new ValidationError("You cannot change your own role");
    nextRole = await findRole(data.roleId!);
    assertCanAssignRole(actor, nextRole);
  }
  const activeChanged = data.active !== undefined && data.active !== existing.active;
  if (activeChanged && isSelf) throw new ValidationError("You cannot deactivate your own account");
  const nameChanged = data.name !== undefined && data.name !== existing.name;
  const emailChanged = data.email !== undefined && data.email !== existing.email;
  if (emailChanged) await assertEmailFree(data.email!, id);

  const losesSuperAdmin =
    isSuperAdminRole(existing.role) &&
    existing.active &&
    ((activeChanged && data.active === false) || (roleChanged && !isSuperAdminRole(nextRole)));
  if (losesSuperAdmin && (await otherActiveSuperAdmins(id)) === 0) {
    throw new ValidationError(LAST_SUPER_ADMIN_MESSAGE);
  }
  if (!roleChanged && !activeChanged && !nameChanged && !emailChanged) return toUserView(actor, existing);

  // A new role or a deactivation signs the person out everywhere.
  const revokeSessions = roleChanged || (activeChanged && data.active === false);
  const updated = await withFriendlyDbErrors(() =>
    prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: {
          name: nameChanged ? data.name : undefined,
          email: emailChanged ? data.email : undefined,
          roleId: roleChanged ? nextRole.id : undefined,
          active: activeChanged ? data.active : undefined,
          sessionVersion: revokeSessions ? { increment: 1 } : undefined,
        },
        select: userViewSelect,
      });
      if (nameChanged || emailChanged || roleChanged) {
        const before: Record<string, string> = {};
        const after: Record<string, string> = {};
        if (nameChanged) [before.name, after.name] = [existing.name, updated.name];
        if (emailChanged) [before.email, after.email] = [existing.email, updated.email];
        if (roleChanged) [before.role, after.role] = [existing.role.name, updated.role.name];
        await writeAudit(
          {
            actor,
            action: "UPDATE",
            entityType: "User",
            entityId: id,
            summary: roleChanged
              ? `Changed ${updated.email} from ${existing.role.name} to ${updated.role.name}`
              : `Updated account ${updated.email}`,
            before,
            after,
          },
          tx,
        );
      }
      if (activeChanged) {
        await writeAudit(
          {
            actor,
            action: updated.active ? "ACTIVATE" : "DEACTIVATE",
            entityType: "User",
            entityId: id,
            summary: `${updated.active ? "Reactivated" : "Deactivated"} ${updated.email}`,
            before: { active: existing.active },
            after: { active: updated.active },
          },
          tx,
        );
      }
      return updated;
    }),
  );
  return toUserView(actor, updated);
}

/**
 * Admin password reset. Body { password } sets a chosen password; { generate: true }
 * creates one and returns it once. Either way the person must change it at next sign-in
 * and every existing session ends.
 */
export async function resetUserPassword(
  actor: SessionUser,
  id: string,
  input: unknown,
): Promise<{ user: UserView; temporaryPassword?: string }> {
  assertCan(actor, "user:manage");
  const data = adminPasswordResetSchema.parse(input);
  if (actor.id === id) throw new ValidationError("Use your account page to change your own password");
  const existing = await prisma.user.findUnique({ where: { id }, select: userViewSelect });
  if (!existing) throw new NotFoundError("User not found");
  assertCanManageUser(actor, existing);
  const generated = "generate" in data;
  const password = generated ? generateTemporaryPassword() : data.password;
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const updated = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id },
      data: { passwordHash, mustChangePassword: true, sessionVersion: { increment: 1 } },
      select: userViewSelect,
    });
    await writeAudit(
      {
        actor,
        action: "PASSWORD_RESET",
        entityType: "User",
        entityId: id,
        summary: `Reset the password for ${updated.email}`,
        after: { generated, mustChangePassword: true },
      },
      tx,
    );
    return updated;
  });
  return { user: toUserView(actor, updated), ...(generated ? { temporaryPassword: password } : {}) };
}

/**
 * Self-service password change. Verifies the current password (rate limited like sign-in),
 * clears mustChangePassword and ends every other session. Returns the new session version
 * so the caller can re-issue this device's cookie.
 */
export async function changeOwnPassword(actor: SessionUser, input: unknown): Promise<{ sessionVersion: number }> {
  const data = passwordChangeSchema.parse(input);
  // Each attempt is counted before the current password is checked (one atomic statement),
  // so a burst of parallel guesses cannot all get past the limit.
  const limits: LoginLimit[] = [{ key: `password-change:${actor.id}`, max: 8, clearOnSuccess: true }];
  try {
    await reserveLoginAttempt(limits);
  } catch (error) {
    if (error instanceof LoginRateLimitError) throw new ValidationError(error.message);
    throw error;
  }
  const user = await prisma.user.findUnique({ where: { id: actor.id }, select: { passwordHash: true, active: true } });
  if (!user || !user.active) throw new NotFoundError("User not found");
  if (!(await bcrypt.compare(data.currentPassword, user.passwordHash))) {
    throw new ValidationError("Your current password is incorrect");
  }
  await releaseLoginAttempt(limits);
  const passwordHash = await bcrypt.hash(data.newPassword, BCRYPT_ROUNDS);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: actor.id },
      data: { passwordHash, mustChangePassword: false, sessionVersion: { increment: 1 } },
      select: { sessionVersion: true },
    });
    await writeAudit(
      {
        actor,
        action: "PASSWORD_CHANGE",
        entityType: "User",
        entityId: actor.id,
        summary: `${actor.email} changed their password`,
      },
      tx,
    );
    return updated;
  });
}

// ---------------------------------------------------------------------------
// Sign-in / sign-out
// ---------------------------------------------------------------------------

export type AuthenticatedUser = {
  id: string;
  email: string;
  name: string;
  roleName: string;
  sessionVersion: number;
  mustChangePassword: boolean;
};

const loginAccountSelect = {
  id: true,
  email: true,
  name: true,
  active: true,
  passwordHash: true,
  sessionVersion: true,
  mustChangePassword: true,
  role: { select: { name: true } },
} satisfies Prisma.UserSelect;

type LoginAccount = Prisma.UserGetPayload<{ select: typeof loginAccountSelect }>;

/**
 * The account row a sign-in checks the password against (a read only). The login route
 * starts it alongside the rate-limit reservation and passes it to authenticate().
 */
export function findLoginAccount(email: string): Promise<LoginAccount | null> {
  return prisma.user.findUnique({ where: { email: email.toLowerCase().trim() }, select: loginAccountSelect });
}

export async function authenticate(
  email: string,
  password: string,
  account: Promise<LoginAccount | null> = findLoginAccount(email),
): Promise<AuthenticatedUser | null> {
  const user = await account;
  if (!user || !user.active) {
    await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
    return null;
  }
  const match = await bcrypt.compare(password, user.passwordHash);
  if (!match) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    roleName: user.role.name,
    sessionVersion: user.sessionVersion,
    mustChangePassword: user.mustChangePassword,
  };
}

const CUID_BLOCK = 36 ** 4;
const cuidFingerprint = randomInt(CUID_BLOCK).toString(36).padStart(4, "0");
let cuidCounter = randomInt(CUID_BLOCK);
const cuidBlock = (value: number) => value.toString(36).padStart(4, "0").slice(-4);

/** An id in the format Prisma's cuid() default gives AuditLog rows ("c" + 24 base-36 chars). */
function newCuid(): string {
  cuidCounter = (cuidCounter + 1) % CUID_BLOCK;
  const time = Date.now().toString(36).padStart(8, "0").slice(-8);
  return `c${time}${cuidBlock(cuidCounter)}${cuidFingerprint}${cuidBlock(randomInt(CUID_BLOCK))}${cuidBlock(randomInt(CUID_BLOCK))}`;
}

/**
 * Stamps lastLoginAt and writes the LOGIN audit entry (the same row writeAudit would) in one
 * statement: still all-or-nothing, but one database round trip instead of the four an
 * interactive transaction takes (BEGIN, UPDATE, INSERT, COMMIT). Timestamps are UTC in
 * "timestamp without time zone" columns, as Prisma writes them; updatedAt is set as
 * Prisma's @updatedAt would.
 */
export async function recordLogin(user: AuthenticatedUser): Promise<void> {
  const written = await prisma.$executeRaw`
    WITH stamped AS (
      UPDATE "User"
      SET "lastLoginAt" = (now() AT TIME ZONE 'UTC'), "updatedAt" = (now() AT TIME ZONE 'UTC')
      WHERE "id" = ${user.id}
      RETURNING "id"
    )
    INSERT INTO "AuditLog" ("id", "actorId", "actorEmail", "actorName", "action", "entityType", "entityId", "summary", "createdAt")
    SELECT ${newCuid()}, "id", ${user.email}, ${user.name}, 'LOGIN', 'User', "id", ${`${user.email} signed in`}, (now() AT TIME ZONE 'UTC')
    FROM stamped`;
  // Same outcome as the update of a missing row before: the sign-in fails.
  if (written !== 1) throw new NotFoundError("User not found");
}

/** Logout: bumping sessionVersion revokes this token (and any copy of it) server-side. */
export async function endSessions(user: SessionUser): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { sessionVersion: { increment: 1 } } });
    await writeAudit(
      { actor: user, action: "LOGOUT", entityType: "User", entityId: user.id, summary: `${user.email} signed out` },
      tx,
    );
  });
}
