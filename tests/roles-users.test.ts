import { beforeEach, describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { ALL_ACTIONS, SYSTEM_ROLE_DEFAULTS, SYSTEM_ROLE_KEYS, type Action } from "@/lib/permissions";
import { withFriendlyDbErrors } from "@/lib/db-errors";
import {
  authenticate,
  createUser,
  getUser,
  listUsers,
  resetUserPassword,
  updateUser,
} from "@/lib/services/users";
import { createRole, deleteRole, getRole, listAssignableRoles, listRoles, updateRole } from "@/lib/services/roles";
import { createConsultant } from "@/lib/services/consultants";
import { createPlan } from "@/lib/services/plans";
import { recordPayment } from "@/lib/services/payments";
import { verifyPayment } from "@/lib/services/verification";
import { asActor, loadTestUser, makeRole, makeUser, resetDb, systemRole, type TestUser } from "./helpers";

beforeEach(async () => {
  await resetDb();
});

/** A user holding a fresh custom role with exactly these permissions. */
async function userWithPermissions(name: string, permissions: Action[], email = `${name.toLowerCase().replace(/\W+/g, ".")}@example.com`) {
  const role = await makeRole(name, permissions);
  return { role, user: await makeUser({ roleId: role.id }, email, { name }) };
}

describe("system roles (migration)", () => {
  it("creates the four system roles with fixed ids, names, descriptions and default permissions", async () => {
    const roles = await prisma.role.findMany({ where: { key: { not: null } } });
    expect(roles).toHaveLength(4);
    for (const key of SYSTEM_ROLE_KEYS) {
      const row = roles.find((role) => role.key === key)!;
      const expected = SYSTEM_ROLE_DEFAULTS[key];
      expect(row).toMatchObject({ id: expected.id, name: expected.name, description: expected.description, isSystem: true });
      expect(row.permissions).toEqual([...expected.permissions]);
    }
  });

  it("locks the Data API roles out of the Role table when they exist", async () => {
    const [rls] = await prisma.$queryRaw<{ relrowsecurity: boolean }[]>`
      SELECT relrowsecurity FROM pg_class WHERE relname = 'Role'`;
    expect(rls.relrowsecurity).toBe(true);
    const anon = await prisma.$queryRaw<{ exists: boolean }[]>`SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') AS "exists"`;
    if (anon[0].exists) {
      const [grant] = await prisma.$queryRaw<{ can: boolean }[]>`SELECT has_table_privilege('anon', '"Role"', 'SELECT') AS "can"`;
      expect(grant.can).toBe(false);
    }
  });
});

describe("effective permissions in the session user", () => {
  it("gives Super Admin every permission even if the stored list is emptied", async () => {
    await prisma.role.update({ where: { key: "SUPER_ADMIN" }, data: { permissions: [] } });
    const admin = await makeUser("SUPER_ADMIN");
    expect(admin.permissions).toEqual([...ALL_ACTIONS]);
    expect(admin.isSuperAdmin).toBe(true);
    expect(admin).toMatchObject({ roleKey: "SUPER_ADMIN", roleName: "Super Admin", mustChangePassword: false });
  });

  it("applies custom role permissions, and edits to them, on the next load", async () => {
    const { role, user } = await userWithPermissions("Reporter", ["report:view"]);
    expect(user.permissions).toEqual(["report:view"]);
    expect(user.isSuperAdmin).toBe(false);
    expect(user.roleKey).toBeNull();
    await prisma.role.update({ where: { id: role.id }, data: { permissions: ["report:export"] } });
    expect((await loadTestUser(user.id)).permissions).toEqual(["report:view", "report:export"]);
  });

  it("enforces custom roles in the existing services", async () => {
    const admin = asActor(await makeUser("SUPER_ADMIN"));
    const { user: recorder } = await userWithPermissions("Recorder", ["payment:record"]);
    const { user: creator } = await userWithPermissions("Creator", ["consultant:create"]);
    const consultant = await createConsultant(asActor(creator), {
      name: "Custom Person",
      phone: "+1 416 555 0170",
      email: "custom.person@example.com",
      currency: "USD",
    });
    await expect(
      createPlan(asActor(creator), consultant.id, { label: "Nope", instalments: [{ dueDate: "2026-01-01", amountCents: 100 }] }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    const plan = await createPlan(admin, consultant.id, {
      label: "Custom plan",
      instalments: [{ dueDate: "2026-01-01", amountCents: 1_000 }],
    });
    await recordPayment(asActor(recorder), plan.instalments[0].id, { amountReceivedCents: 1_000, dateReceived: "2026-01-02" });
    await expect(
      verifyPayment(asActor(recorder), plan.instalments[0].id, { decision: "confirm" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("lets a role with payment:verify_own confirm its own payments, and not one without it", async () => {
    const admin = asActor(await makeUser("SUPER_ADMIN"));
    const { user: selfVerifier } = await userWithPermissions("Self verifier", ["payment:record", "payment:verify_own"]);
    const { user: verifier } = await userWithPermissions("Verifier", ["payment:record", "payment:verify"]);
    const consultant = await createConsultant(admin, {
      name: "Self Person",
      phone: "+1 416 555 0171",
      email: "self.person@example.com",
      currency: "CAD",
    });
    const plan = await createPlan(admin, consultant.id, {
      label: "Self plan",
      instalments: [
        { dueDate: "2026-01-01", amountCents: 1_000 },
        { dueDate: "2026-02-01", amountCents: 1_000 },
      ],
    });
    const [first, second] = plan.instalments;
    await recordPayment(asActor(verifier), first.id, { amountReceivedCents: 1_000, dateReceived: "2026-01-02" });
    await expect(verifyPayment(asActor(verifier), first.id, { decision: "confirm" })).rejects.toThrow(
      /someone else with permission to verify payments/,
    );
    await recordPayment(asActor(selfVerifier), second.id, { amountReceivedCents: 1_000, dateReceived: "2026-02-02" });
    const confirmed = await verifyPayment(asActor(selfVerifier), second.id, { decision: "confirm" });
    expect(confirmed.verificationStatus).toBe("CONFIRMED");
  });
});

describe("users service", () => {
  it("creates users with a role, forces a password change by default, and audits without the password", async () => {
    const admin = asActor(await makeUser("SUPER_ADMIN"));
    const viewerRole = await systemRole("VIEWER");
    const created = await createUser(admin, {
      name: "Nina Park",
      email: "Nina.Park@Example.com",
      roleId: viewerRole.id,
      password: "Startpass123",
    });
    expect(created).toMatchObject({
      name: "Nina Park",
      email: "nina.park@example.com",
      active: true,
      mustChangePassword: true,
      lastLoginAt: null,
      role: { id: viewerRole.id, key: "VIEWER", name: "Viewer", isSuperAdmin: false },
      createdBy: { id: admin.id, name: admin.name },
      isSelf: false,
      canManage: true,
    });
    const skip = await createUser(admin, {
      name: "No Change",
      email: "nochange@example.com",
      roleId: viewerRole.id,
      password: "Startpass123",
      mustChangePassword: false,
    });
    expect(skip.mustChangePassword).toBe(false);
    await expect(
      createUser(admin, { name: "Dup", email: "NINA.park@example.com", roleId: viewerRole.id, password: "Startpass123" }),
    ).rejects.toThrow(/already has an account/);
    await expect(
      createUser(admin, { name: "Bad Role", email: "bad@example.com", roleId: "nope", password: "Startpass123" }),
    ).rejects.toThrow(/valid role/);
    await expect(
      createUser(admin, { name: "Weak", email: "weak@example.com", roleId: viewerRole.id, password: "short1" }),
    ).rejects.toThrow(/at least 10/);

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityType: "User", action: "CREATE", entityId: created.id } });
    expect(audit.after).toEqual({ name: "Nina Park", email: "nina.park@example.com", role: "Viewer", active: true });
    expect(JSON.stringify(audit)).not.toContain("Startpass123");
  });

  it("lists users with search, role and status filters", async () => {
    const admin = asActor(await makeUser("SUPER_ADMIN", "boss@example.com", { name: "Amina Boss" }));
    await makeUser("VIEWER", "owen@example.com", { name: "Owen Brooks" });
    await makeUser("ACCOUNTS_STAFF", "priya@example.com", { name: "Priya Singh", active: false });
    expect((await listUsers(admin)).map((user) => user.email)).toEqual([
      "boss@example.com",
      "owen@example.com",
      "priya@example.com",
    ]);
    expect((await listUsers(admin, { q: "BROOKS" })).map((user) => user.email)).toEqual(["owen@example.com"]);
    expect((await listUsers(admin, { q: "priya@" })).map((user) => user.email)).toEqual(["priya@example.com"]);
    const staffRole = await systemRole("ACCOUNTS_STAFF");
    expect((await listUsers(admin, { roleId: staffRole.id })).map((user) => user.email)).toEqual(["priya@example.com"]);
    expect((await listUsers(admin, { status: "inactive" })).map((user) => user.email)).toEqual(["priya@example.com"]);
    expect((await listUsers(admin, { status: "active" })).map((user) => user.email)).toEqual([
      "boss@example.com",
      "owen@example.com",
    ]);
    const self = (await listUsers(admin)).find((user) => user.id === admin.id)!;
    expect(self.isSelf).toBe(true);
    await expect(getUser(admin, "missing")).rejects.toBeInstanceOf(NotFoundError);

    const viewer = asActor(await makeUser("VIEWER", "plain.viewer@example.com"));
    await expect(listUsers(viewer)).rejects.toBeInstanceOf(ForbiddenError);
    const { user: lister } = await userWithPermissions("Lister", ["user:view"]);
    const listed = await listUsers(asActor(lister));
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.every((user) => user.canManage === false)).toBe(true);
  });

  it("updates name, email, role and status with audit entries, and ends sessions on role change and deactivation", async () => {
    const admin = asActor(await makeUser("SUPER_ADMIN"));
    const staff = await makeUser("ACCOUNTS_STAFF", "staff@example.com", { name: "Staff Person" });
    const viewerRole = await systemRole("VIEWER");

    const renamed = await updateUser(admin, staff.id, { name: "Staff Renamed", email: "Staff.New@example.com" });
    expect(renamed).toMatchObject({ name: "Staff Renamed", email: "staff.new@example.com" });
    expect((await loadTestUser(staff.id)).sessionVersion).toBe(0);

    const moved = await updateUser(admin, staff.id, { roleId: viewerRole.id });
    expect(moved.role.name).toBe("Viewer");
    expect((await loadTestUser(staff.id)).sessionVersion).toBe(1);

    const off = await updateUser(admin, staff.id, { active: false });
    expect(off.active).toBe(false);
    expect((await loadTestUser(staff.id)).sessionVersion).toBe(2);
    const on = await updateUser(admin, staff.id, { active: true });
    expect(on.active).toBe(true);

    const audit = await prisma.auditLog.findMany({ where: { entityType: "User", entityId: staff.id }, orderBy: { createdAt: "asc" } });
    expect(audit.map((row) => row.action)).toEqual(["UPDATE", "UPDATE", "DEACTIVATE", "ACTIVATE"]);
    expect(audit[0].before).toEqual({ name: "Staff Person", email: "staff@example.com" });
    expect(audit[0].after).toEqual({ name: "Staff Renamed", email: "staff.new@example.com" });
    expect(audit[1].before).toEqual({ role: "Accounts Staff" });
    expect(audit[1].after).toEqual({ role: "Viewer" });
    expect(audit[2].after).toEqual({ active: false });

    // No-op updates write nothing.
    await updateUser(admin, staff.id, { name: "Staff Renamed" });
    expect(await prisma.auditLog.count({ where: { entityType: "User", entityId: staff.id } })).toBe(4);
    await expect(updateUser(admin, staff.id, {})).rejects.toThrow(/Nothing to update/);
    await expect(updateUser(admin, staff.id, { role: "ADMIN" })).rejects.toThrow();
    await makeUser("VIEWER", "taken@example.com");
    await expect(updateUser(admin, staff.id, { email: "taken@example.com" })).rejects.toThrow(/already has an account/);
  });

  it("resets passwords: chosen or generated (returned once), forces a change, ends sessions, never logs the password", async () => {
    const admin = asActor(await makeUser("SUPER_ADMIN"));
    const staff = await makeUser("ACCOUNTS_STAFF", "reset.staff@example.com");

    const chosen = await resetUserPassword(admin, staff.id, { password: "Chosenpass123" });
    expect(chosen.temporaryPassword).toBeUndefined();
    expect(chosen.user.mustChangePassword).toBe(true);
    expect(await authenticate("reset.staff@example.com", "Chosenpass123")).toMatchObject({ id: staff.id, sessionVersion: 1 });

    const generated = await resetUserPassword(admin, staff.id, { generate: true });
    expect(generated.temporaryPassword).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(generated.temporaryPassword).toMatch(/[A-Za-z]/);
    expect(generated.temporaryPassword).toMatch(/[0-9]/);
    expect(await authenticate("reset.staff@example.com", generated.temporaryPassword!)).toMatchObject({ sessionVersion: 2 });
    expect(await authenticate("reset.staff@example.com", "Chosenpass123")).toBeNull();

    await expect(resetUserPassword(admin, staff.id, {})).rejects.toThrow();
    await expect(resetUserPassword(admin, staff.id, { password: "short" })).rejects.toThrow();
    await expect(resetUserPassword(admin, staff.id, { generate: false })).rejects.toThrow();

    const audit = await prisma.auditLog.findMany({ where: { action: "PASSWORD_RESET", entityId: staff.id } });
    expect(audit).toHaveLength(2);
    const text = JSON.stringify(audit);
    expect(text).not.toContain("Chosenpass123");
    expect(text).not.toContain(generated.temporaryPassword!);
  });
});

describe("privilege escalation rules", () => {
  it("only a Super Admin may assign the Super Admin role", async () => {
    const superAdmin = asActor(await makeUser("SUPER_ADMIN"));
    const superRole = await systemRole("SUPER_ADMIN");
    // A manager holding every permission is still not a Super Admin.
    const { user: everything } = await userWithPermissions("Everything", [...ALL_ACTIONS]);
    const target = await makeUser("VIEWER", "target@example.com");
    await expect(updateUser(asActor(everything), target.id, { roleId: superRole.id })).rejects.toThrow(
      /Only a Super Admin can assign the Super Admin role/,
    );
    await expect(
      createUser(asActor(everything), { name: "Sneaky", email: "sneaky@example.com", roleId: superRole.id, password: "Startpass123" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listAssignableRoles(asActor(everything))).map((role) => role.key)).not.toContain("SUPER_ADMIN");
    const promoted = await updateUser(superAdmin, target.id, { roleId: superRole.id });
    expect(promoted.role.isSuperAdmin).toBe(true);
  });

  it("only a Super Admin may edit, reset or deactivate a Super Admin", async () => {
    await makeUser("SUPER_ADMIN", "root@example.com");
    const other = await makeUser("SUPER_ADMIN", "root2@example.com");
    const { user: manager } = await userWithPermissions("Everything", [...ALL_ACTIONS]);
    for (const attempt of [
      () => updateUser(asActor(manager), other.id, { name: "Hacked" }),
      () => updateUser(asActor(manager), other.id, { active: false }),
      () => resetUserPassword(asActor(manager), other.id, { generate: true }),
    ]) {
      await expect(attempt()).rejects.toThrow(/Only a Super Admin can change a Super Admin's account/);
    }
  });

  it("a user manager can only assign roles, and manage users, within their own permissions", async () => {
    const { user: manager } = await userWithPermissions("User manager", ["user:manage", "consultant:view", "report:view", "dashboard:view"]);
    const viewerRole = await systemRole("VIEWER"); // dashboard, consultant:view, report:view, report:export
    const narrow = await makeRole("Narrow", ["report:view"]);
    const withRoleManage = await makeRole("Role admins", ["role:manage", "role:view"]);

    const created = await createUser(asActor(manager), {
      name: "Narrow Person",
      email: "narrow@example.com",
      roleId: narrow.id,
      password: "Startpass123",
    });
    // Viewer includes report:export, which the manager lacks.
    await expect(
      createUser(asActor(manager), { name: "Viewer Person", email: "v@example.com", roleId: viewerRole.id, password: "Startpass123" }),
    ).rejects.toThrow(/report:export/);
    // Cannot hand out role:manage they do not hold.
    await expect(updateUser(asActor(manager), created.id, { roleId: withRoleManage.id })).rejects.toThrow(/role:manage/);

    const viewer = await makeUser("VIEWER", "existing.viewer@example.com");
    await expect(updateUser(asActor(manager), viewer.id, { name: "Changed" })).rejects.toThrow(
      /no permissions beyond your own/,
    );
    await expect(resetUserPassword(asActor(manager), viewer.id, { generate: true })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await updateUser(asActor(manager), created.id, { active: false })).active).toBe(false);

    const assignable = (await listAssignableRoles(asActor(manager))).map((role) => role.name);
    expect(assignable).toContain("Narrow");
    expect(assignable).toContain("User manager");
    expect(assignable).not.toContain("Viewer");
    expect(assignable).not.toContain("Role admins");
    const users = await listUsers(asActor(manager));
    expect(users.find((user) => user.id === viewer.id)?.canManage).toBe(false);
    expect(users.find((user) => user.id === created.id)?.canManage).toBe(true);
  });

  it("nobody can change their own role, deactivate themselves or admin-reset their own password", async () => {
    const admin = asActor(await makeUser("SUPER_ADMIN"));
    await makeUser("SUPER_ADMIN", "second.root@example.com");
    const viewerRole = await systemRole("VIEWER");
    await expect(updateUser(admin, admin.id, { roleId: viewerRole.id })).rejects.toThrow(/your own role/);
    await expect(updateUser(admin, admin.id, { active: false })).rejects.toThrow(/deactivate your own account/);
    await expect(resetUserPassword(admin, admin.id, { generate: true })).rejects.toThrow(/account page/);
    // Editing your own name is fine.
    expect((await updateUser(admin, admin.id, { name: "Still Me" })).name).toBe("Still Me");

    const { user: manager } = await userWithPermissions("Self manager", ["user:manage"]);
    const narrow = await makeRole("Narrower", ["user:view"]);
    await expect(updateUser(asActor(manager), manager.id, { roleId: narrow.id })).rejects.toThrow(/your own role/);
  });

  it("keeps at least one active Super Admin (service check)", async () => {
    const root = await makeUser("SUPER_ADMIN", "root@example.com");
    const second = await makeUser("SUPER_ADMIN", "second@example.com");
    const adminRole = await systemRole("ADMIN");
    // Two Super Admins: one may demote/deactivate the other.
    await updateUser(asActor(root), second.id, { roleId: adminRole.id });
    // The demoted user's next request sees the Admin role, which has no user:manage.
    await expect(updateUser(asActor(await loadTestUser(second.id)), root.id, { active: false })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    // Now root is the last one. Another Super Admin is needed to even try, so promote one,
    // deactivate it, and check the inactive one does not count.
    const third = await makeUser("SUPER_ADMIN", "third@example.com", { active: false });
    await expect(updateUser(asActor(third), root.id, { active: false })).rejects.toThrow(/Keep at least one active Super Admin/);
    await expect(updateUser(asActor(third), root.id, { roleId: adminRole.id })).rejects.toThrow(
      /Keep at least one active Super Admin/,
    );
    expect((await loadTestUser(root.id)).active).toBe(true);
  });

  it("keeps at least one active Super Admin even against direct writes (database trigger)", async () => {
    const root = await makeUser("SUPER_ADMIN", "root@example.com");
    const backup = await makeUser("ADMIN", "backup@example.com");
    const adminRole = await systemRole("ADMIN");
    const superRole = await systemRole("SUPER_ADMIN");

    await expect(prisma.$executeRaw`UPDATE "User" SET "active" = false WHERE "id" = ${root.id}`).rejects.toThrow(
      /MIG_LAST_SUPER_ADMIN/,
    );
    await expect(prisma.$executeRaw`UPDATE "User" SET "roleId" = ${adminRole.id} WHERE "id" = ${root.id}`).rejects.toThrow(
      /MIG_LAST_SUPER_ADMIN/,
    );
    await expect(prisma.$executeRaw`DELETE FROM "User" WHERE "id" = ${root.id}`).rejects.toThrow(/MIG_LAST_SUPER_ADMIN/);
    // Through Prisma, mapped to the friendly message.
    await expect(
      withFriendlyDbErrors(() => prisma.user.update({ where: { id: root.id }, data: { active: false } })),
    ).rejects.toThrow(new ValidationError("Keep at least one active Super Admin"));
    // Deferred to COMMIT: demote-then-promote inside one transaction is fine.
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: root.id }, data: { roleId: adminRole.id } });
      await tx.user.update({ where: { id: backup.id }, data: { roleId: superRole.id } });
    });
    expect((await loadTestUser(backup.id)).isSuperAdmin).toBe(true);
    // Other columns on the last Super Admin can change freely.
    await prisma.$executeRaw`UPDATE "User" SET "sessionVersion" = "sessionVersion" + 1 WHERE "id" = ${backup.id}`;
  });
});

describe("roles service", () => {
  it("lists roles in order with user counts and per-actor flags", async () => {
    const admin = asActor(await makeUser("SUPER_ADMIN"));
    await makeUser("VIEWER", "v1@example.com");
    await makeUser("VIEWER", "v2@example.com");
    await makeRole("Auditors", ["audit:view"]);
    const roles = await listRoles(admin);
    expect(roles.map((role) => role.name)).toEqual(["Super Admin", "Admin", "Accounts Staff", "Viewer", "Auditors"]);
    expect(roles.find((role) => role.key === "VIEWER")).toMatchObject({ userCount: 2, isSystem: true, canEdit: true, canDelete: false });
    expect(roles.find((role) => role.name === "Auditors")).toMatchObject({ userCount: 0, isSystem: false, canDelete: true, key: null });
    expect(roles[0]).toMatchObject({ isSuperAdmin: true, permissions: [...ALL_ACTIONS], userCount: 1 });
    const viewer = asActor(await makeUser("VIEWER", "v3@example.com"));
    await expect(listRoles(viewer)).rejects.toBeInstanceOf(ForbiddenError);
    const { user: roleViewer } = await userWithPermissions("Role viewer", ["role:view"]);
    expect((await listRoles(asActor(roleViewer))).every((role) => !role.canEdit && !role.canDelete)).toBe(true);
    await expect(getRole(admin, "missing")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("creates roles with normalized permissions, unique names (any case) and an audit entry", async () => {
    const admin = asActor(await makeUser("SUPER_ADMIN"));
    const role = await createRole(admin, {
      name: "Collections",
      description: "Chases late payments",
      permissions: ["payment:record", "report:export", "payment:record"],
    });
    expect(role).toMatchObject({
      name: "Collections",
      description: "Chases late payments",
      permissions: ["consultant:view", "payment:record", "report:view", "report:export"],
      isSystem: false,
      userCount: 0,
    });
    await expect(createRole(admin, { name: "collections", permissions: [] })).rejects.toThrow(/already exists/);
    await expect(createRole(admin, { name: "SUPER ADMIN", permissions: [] })).rejects.toThrow(/already exists/);
    await expect(createRole(admin, { name: "Bogus", permissions: ["payment:steal"] })).rejects.toThrow(/Unknown permission/);
    await expect(createRole(admin, { name: "X", permissions: [] })).rejects.toThrow(/Name the role/);
    // The case-insensitive unique index backs the service check.
    await expect(prisma.role.create({ data: { name: "COLLECTIONS" } })).rejects.toThrow(/lower\(name\)/);
    await expect(withFriendlyDbErrors(() => prisma.role.create({ data: { name: "COLLECTIONS" } }))).rejects.toThrow(
      new ValidationError("A role with that name already exists"),
    );

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityType: "Role", action: "CREATE" } });
    expect(audit.after).toEqual({
      name: "Collections",
      description: "Chases late payments",
      permissions: ["consultant:view", "payment:record", "report:view", "report:export"],
    });
  });

  it("updates roles with before/after and added/removed permissions in the audit log", async () => {
    const admin = asActor(await makeUser("SUPER_ADMIN"));
    const role = await createRole(admin, { name: "Ops", permissions: ["report:view", "audit:view"] });
    const updated = await updateRole(admin, role.id, {
      name: "Operations",
      description: "Runs the month end",
      permissions: ["report:view", "sync:run"],
    });
    expect(updated).toMatchObject({ name: "Operations", permissions: ["report:view", "sync:run"] });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityType: "Role", action: "UPDATE", entityId: role.id } });
    expect(audit.before).toEqual({ name: "Ops", description: "", permissions: ["report:view", "audit:view"] });
    expect(audit.after).toEqual({
      name: "Operations",
      description: "Runs the month end",
      permissions: ["report:view", "sync:run"],
      addedPermissions: ["sync:run"],
      removedPermissions: ["audit:view"],
    });
    // Renaming only the case of its own name is allowed; taking another role's name is not.
    expect((await updateRole(admin, role.id, { name: "OPERATIONS" })).name).toBe("OPERATIONS");
    await expect(updateRole(admin, role.id, { name: "viewer" })).rejects.toThrow(/already exists/);
    // System roles (other than Super Admin) are editable.
    const viewerRole = await systemRole("VIEWER");
    const edited = await updateRole(admin, viewerRole.id, { permissions: ["consultant:view", "report:view"] });
    expect(edited.permissions).toEqual(["consultant:view", "report:view"]);
    expect(edited.key).toBe("VIEWER");
  });

  it("keeps the Super Admin role's permissions fixed and lets only Super Admins rename it", async () => {
    const admin = asActor(await makeUser("SUPER_ADMIN"));
    const superRole = await systemRole("SUPER_ADMIN");
    await expect(updateRole(admin, superRole.id, { permissions: ["dashboard:view"] })).rejects.toThrow(
      /always has every permission/,
    );
    const renamed = await updateRole(admin, superRole.id, { description: "Owners", permissions: [...ALL_ACTIONS] });
    expect(renamed).toMatchObject({ description: "Owners", permissions: [...ALL_ACTIONS] });
    const { user: roleAdmin } = await userWithPermissions("Role admin", [...ALL_ACTIONS]);
    await expect(updateRole(asActor(roleAdmin), superRole.id, { description: "Mine now" })).rejects.toThrow(
      /Only a Super Admin can change the Super Admin role/,
    );
    expect((await listRoles(asActor(roleAdmin))).find((role) => role.isSuperAdmin)?.canEdit).toBe(false);
  });

  it("a role manager can only grant permissions they hold and cannot edit their own or a broader role", async () => {
    const { role: ownRole, user: manager } = await userWithPermissions("Role manager", ["role:manage", "report:view"]);
    const actor = asActor(manager);
    const ok = await createRole(actor, { name: "Readers", permissions: ["report:view"] });
    expect(ok.permissions).toEqual(["report:view"]);
    // Cannot grant user:manage (or anything else) they lack.
    await expect(createRole(actor, { name: "Escalated", permissions: ["user:manage"] })).rejects.toThrow(
      /only grant permissions you have yourself \(not: user:view, user:manage\)/,
    );
    // Implied permissions count: report:export implies report:view (held) but export is not held.
    await expect(updateRole(actor, ok.id, { permissions: ["report:export"] })).rejects.toThrow(/report:export/);
    await expect(updateRole(actor, ownRole.id, { permissions: ["role:manage", "report:view", "audit:view"] })).rejects.toThrow(
      /the role you hold/,
    );
    const broader = await makeRole("Broader", ["report:view", "audit:view"]);
    await expect(updateRole(actor, broader.id, { permissions: ["report:view"] })).rejects.toThrow(
      /permissions you do not have/,
    );
    await expect(deleteRole(actor, broader.id)).rejects.toBeInstanceOf(ForbiddenError);
    // A manager-like user who has user:manage but not role:manage cannot touch roles at all.
    const { user: userManager } = await userWithPermissions("User mgr", ["user:manage"]);
    await expect(createRole(asActor(userManager), { name: "Nope", permissions: [] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createRole(asActor(userManager), { name: "Nope2", permissions: ["role:manage"] })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("refuses to delete system roles or roles with users, and deletes unassigned custom roles with an audit row", async () => {
    const admin = asActor(await makeUser("SUPER_ADMIN"));
    const viewerRole = await systemRole("VIEWER");
    await expect(deleteRole(admin, viewerRole.id)).rejects.toThrow(/System roles cannot be deleted/);

    const custom = await createRole(admin, { name: "Temps", permissions: ["report:view"] });
    await makeUser({ roleId: custom.id }, "temp1@example.com");
    await makeUser({ roleId: custom.id }, "temp2@example.com");
    await expect(deleteRole(admin, custom.id)).rejects.toThrow(
      "This role is assigned to 2 users. Move them to another role first.",
    );
    await prisma.user.deleteMany({ where: { roleId: custom.id } });
    expect(await deleteRole(admin, custom.id)).toEqual({ ok: true });
    expect(await prisma.role.findUnique({ where: { id: custom.id } })).toBeNull();
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityType: "Role", action: "DELETE" } });
    expect(audit.before).toEqual({ name: "Temps", description: "", permissions: ["report:view"] });
  });

  it("protects system roles and assigned roles in the database itself", async () => {
    const viewerRole = await systemRole("VIEWER");
    await expect(prisma.$executeRaw`DELETE FROM "Role" WHERE "id" = ${viewerRole.id}`).rejects.toThrow(/MIG_SYSTEM_ROLE/);
    await expect(prisma.$executeRaw`UPDATE "Role" SET "key" = NULL WHERE "id" = ${viewerRole.id}`).rejects.toThrow(
      /MIG_SYSTEM_ROLE/,
    );
    await expect(prisma.$executeRaw`UPDATE "Role" SET "isSystem" = false WHERE "id" = ${viewerRole.id}`).rejects.toThrow(
      /MIG_SYSTEM_ROLE/,
    );
    const custom = await makeRole("Floating", []);
    await expect(prisma.$executeRaw`UPDATE "Role" SET "key" = 'SUPER_ADMIN2' WHERE "id" = ${custom.id}`).rejects.toThrow(
      /MIG_SYSTEM_ROLE/,
    );
    await makeUser({ roleId: custom.id }, "floating@example.com");
    // ON DELETE RESTRICT on User.roleId
    await expect(prisma.$executeRaw`DELETE FROM "Role" WHERE "id" = ${custom.id}`).rejects.toThrow();
    await expect(withFriendlyDbErrors(() => prisma.role.delete({ where: { id: viewerRole.id } }))).rejects.toThrow(
      /System roles cannot be deleted/,
    );
  });
});

describe("authenticate", () => {
  it("returns role name and session version for active users only", async () => {
    const user: TestUser = await makeUser("ACCOUNTS_STAFF", "auth@example.com");
    expect(await authenticate("AUTH@example.com", "Testpass123")).toEqual({
      id: user.id,
      email: "auth@example.com",
      name: "ACCOUNTS_STAFF",
      roleName: "Accounts Staff",
      sessionVersion: 0,
      mustChangePassword: false,
    });
    // The login form uses this flag to go straight to the password page.
    await prisma.user.update({ where: { id: user.id }, data: { mustChangePassword: true } });
    expect(await authenticate("auth@example.com", "Testpass123")).toMatchObject({ mustChangePassword: true });
    await prisma.user.update({ where: { id: user.id }, data: { active: false } });
    expect(await authenticate("auth@example.com", "Testpass123")).toBeNull();
    expect(await bcrypt.compare("Testpass123", (await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash)).toBe(true);
  });
});

