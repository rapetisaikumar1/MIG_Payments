import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";
import { prisma } from "@/lib/prisma";
import { authSecretKey } from "@/lib/jwt";
import { getSession, requirePagePermission, requirePageUser } from "@/lib/session";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as logoutRoute } from "@/app/api/auth/logout/route";
import { POST as accountPasswordRoute } from "@/app/api/account/password/route";
import { GET as listUsersRoute, POST as createUserRoute } from "@/app/api/users/route";
import { GET as getUserRoute, PATCH as patchUserRoute } from "@/app/api/users/[id]/route";
import { POST as resetPasswordRoute } from "@/app/api/users/[id]/password/route";
import { GET as listRolesRoute, POST as createRoleRoute } from "@/app/api/roles/route";
import { GET as assignableRolesRoute } from "@/app/api/roles/assignable/route";
import { DELETE as deleteRoleRoute, GET as getRoleRoute, PATCH as patchRoleRoute } from "@/app/api/roles/[id]/route";
import { GET as exportRoute } from "@/app/api/reports/export/route";
import { POST as createConsultantRoute } from "@/app/api/consultants/route";
import { jsonRequest, makeRole, makeUser, params, resetDb, setToken, systemRole, signInAs } from "./helpers";

// A cookie jar backed by one global token, so routes that set or clear the session cookie
// (login, logout, password change) are visible to the next call.
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => {
      const value = (globalThis as { __migToken?: string }).__migToken;
      return value ? { name: "mig_session", value } : undefined;
    },
    set: (_name: string, value: string) => {
      (globalThis as { __migToken?: string }).__migToken = value;
    },
    delete: () => {
      (globalThis as { __migToken?: string }).__migToken = undefined;
    },
  }),
}));

function currentToken() {
  return (globalThis as { __migToken?: string }).__migToken;
}

async function redirectTarget(promise: Promise<unknown>): Promise<string | null> {
  const error = (await promise.then(() => null).catch((e: unknown) => e)) as { digest?: string } | null;
  return error?.digest?.split(";")[2] ?? null;
}

beforeEach(async () => {
  await resetDb();
  setToken(undefined);
});

describe("new routes: 401 without a session, 403 without the permission", () => {
  it("guards every users, roles and account route", async () => {
    const target = await makeUser("ACCOUNTS_STAFF", "target@example.com");
    const role = await makeRole("Temp", ["report:view"]);
    const calls: [string, () => Promise<Response>][] = [
      ["GET /api/users", () => listUsersRoute(jsonRequest("/api/users", "GET"))],
      ["POST /api/users", () => createUserRoute(jsonRequest("/api/users", "POST", { name: "A B", email: "ab@example.com", roleId: role.id, password: "Startpass123" }))],
      ["GET /api/users/:id", () => getUserRoute(jsonRequest(`/api/users/${target.id}`, "GET"), params({ id: target.id }))],
      ["PATCH /api/users/:id", () => patchUserRoute(jsonRequest(`/api/users/${target.id}`, "PATCH", { name: "Changed" }), params({ id: target.id }))],
      ["POST /api/users/:id/password", () => resetPasswordRoute(jsonRequest(`/api/users/${target.id}/password`, "POST", { generate: true }), params({ id: target.id }))],
      ["GET /api/roles", () => listRolesRoute()],
      ["POST /api/roles", () => createRoleRoute(jsonRequest("/api/roles", "POST", { name: "New", permissions: [] }))],
      ["GET /api/roles/assignable", () => assignableRolesRoute()],
      ["GET /api/roles/:id", () => getRoleRoute(jsonRequest(`/api/roles/${role.id}`, "GET"), params({ id: role.id }))],
      ["PATCH /api/roles/:id", () => patchRoleRoute(jsonRequest(`/api/roles/${role.id}`, "PATCH", { name: "Renamed" }), params({ id: role.id }))],
      ["DELETE /api/roles/:id", () => deleteRoleRoute(jsonRequest(`/api/roles/${role.id}`, "DELETE"), params({ id: role.id }))],
    ];

    for (const [label, call] of calls) {
      setToken(undefined);
      expect([label, (await call()).status]).toEqual([label, 401]);
    }
    expect((await accountPasswordRoute(jsonRequest("/api/account/password", "POST", { currentPassword: "x", newPassword: "Brandnew1234" }))).status).toBe(401);

    await signInAs(await makeUser("VIEWER", "viewer@example.com"));
    for (const [label, call] of calls) {
      const res = await call();
      expect([label, res.status]).toEqual([label, 403]);
      expect(await res.json()).toEqual({ error: "You do not have permission to do that" });
    }
    // Nothing changed.
    expect(await prisma.role.findUnique({ where: { id: role.id } })).not.toBeNull();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: target.id } })).name).toBe("ACCOUNTS_STAFF");
  });

  it("user:view alone can read users but not roles or writes", async () => {
    const viewerOfUsers = await makeUser({ roleId: (await makeRole("Directory", ["user:view"])).id }, "dir@example.com");
    await signInAs(viewerOfUsers);
    expect((await listUsersRoute(jsonRequest("/api/users", "GET"))).status).toBe(200);
    expect((await getUserRoute(jsonRequest("/x", "GET"), params({ id: viewerOfUsers.id }))).status).toBe(200);
    expect((await listRolesRoute()).status).toBe(403);
    expect((await assignableRolesRoute()).status).toBe(403);
    expect((await patchUserRoute(jsonRequest("/x", "PATCH", { name: "Me Again" }), params({ id: viewerOfUsers.id }))).status).toBe(403);
  });
});

describe("new routes: happy paths and response shapes", () => {
  it("users endpoints", async () => {
    const admin = await makeUser("SUPER_ADMIN", "admin@example.com", { name: "Amina Admin" });
    await signInAs(admin);
    const viewerRole = await systemRole("VIEWER");

    const created = await createUserRoute(
      jsonRequest("/api/users", "POST", { name: "Owen Brooks", email: "owen@example.com", roleId: viewerRole.id, password: "Startpass123" }),
    );
    expect(created.status).toBe(201);
    const user = (await created.json()) as { id: string; role: { name: string }; mustChangePassword: boolean };
    expect(user).toMatchObject({ role: { name: "Viewer" }, mustChangePassword: true });

    const list = await listUsersRoute(jsonRequest("/api/users?q=owen&status=active", "GET"));
    expect(list.status).toBe(200);
    const body = (await list.json()) as { users: { id: string }[] };
    expect(body.users.map((item) => item.id)).toEqual([user.id]);
    expect((await listUsersRoute(jsonRequest("/api/users?status=bogus", "GET"))).status).toBe(400);

    const one = await getUserRoute(jsonRequest("/x", "GET"), params({ id: user.id }));
    expect(await one.json()).toMatchObject({ id: user.id, email: "owen@example.com", canManage: true, isSelf: false });
    expect((await getUserRoute(jsonRequest("/x", "GET"), params({ id: "missing" }))).status).toBe(404);

    const patched = await patchUserRoute(jsonRequest("/x", "PATCH", { active: false }), params({ id: user.id }));
    expect(await patched.json()).toMatchObject({ active: false });
    const selfDeactivate = await patchUserRoute(jsonRequest("/x", "PATCH", { active: false }), params({ id: admin.id }));
    expect(selfDeactivate.status).toBe(400);
    expect(await selfDeactivate.json()).toEqual({ error: "You cannot deactivate your own account" });

    const reset = await resetPasswordRoute(jsonRequest("/x", "POST", { generate: true }), params({ id: user.id }));
    expect(reset.status).toBe(200);
    expect(reset.headers.get("cache-control")).toBe("no-store");
    const resetBody = (await reset.json()) as { user: { mustChangePassword: boolean }; temporaryPassword: string };
    expect(resetBody.user.mustChangePassword).toBe(true);
    expect(resetBody.temporaryPassword).toHaveLength(16);
    const chosen = await resetPasswordRoute(jsonRequest("/x", "POST", { password: "Chosenpass123" }), params({ id: user.id }));
    expect(await chosen.json()).not.toHaveProperty("temporaryPassword");
    const empty = await resetPasswordRoute(jsonRequest("/x", "POST", {}), params({ id: user.id }));
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({ error: "Enter a new password or choose to generate one" });
  });

  it("roles endpoints", async () => {
    await signInAs(await makeUser("SUPER_ADMIN"));
    const created = await createRoleRoute(
      jsonRequest("/api/roles", "POST", { name: "Collections", description: "Late payments", permissions: ["payment:record"] }),
    );
    expect(created.status).toBe(201);
    const role = (await created.json()) as { id: string; permissions: string[]; canDelete: boolean };
    expect(role).toMatchObject({ permissions: ["consultant:view", "payment:record"], canDelete: true });

    const list = (await (await listRolesRoute()).json()) as { roles: { name: string; userCount: number }[] };
    expect(list.roles.map((item) => item.name)).toEqual(["Super Admin", "Admin", "Accounts Staff", "Viewer", "Collections"]);
    expect(list.roles[0].userCount).toBe(1);
    const assignable = (await (await assignableRolesRoute()).json()) as { roles: { name: string }[] };
    expect(assignable.roles).toHaveLength(5);

    const bad = await createRoleRoute(jsonRequest("/api/roles", "POST", { name: "Bad", permissions: ["nope:nope"] }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "Unknown permission: nope:nope" });

    const patched = await patchRoleRoute(jsonRequest("/x", "PATCH", { permissions: ["report:export"] }), params({ id: role.id }));
    expect(await patched.json()).toMatchObject({ permissions: ["report:view", "report:export"] });
    expect((await getRoleRoute(jsonRequest("/x", "GET"), params({ id: role.id }))).status).toBe(200);
    expect((await getRoleRoute(jsonRequest("/x", "GET"), params({ id: "missing" }))).status).toBe(404);

    const viewerRole = await systemRole("VIEWER");
    const system = await deleteRoleRoute(jsonRequest("/x", "DELETE"), params({ id: viewerRole.id }));
    expect(system.status).toBe(400);
    await makeUser({ roleId: role.id }, "collector@example.com");
    const assigned = await deleteRoleRoute(jsonRequest("/x", "DELETE"), params({ id: role.id }));
    expect(await assigned.json()).toEqual({ error: "This role is assigned to 1 user. Move them to another role first." });
    await prisma.user.deleteMany({ where: { roleId: role.id } });
    const deleted = await deleteRoleRoute(jsonRequest("/x", "DELETE"), params({ id: role.id }));
    expect(await deleted.json()).toEqual({ ok: true });
  });

  it("reports export needs report:export", async () => {
    const readOnly = await makeUser({ roleId: (await makeRole("Report reader", ["report:view"])).id }, "reader@example.com");
    await signInAs(readOnly);
    expect((await exportRoute(new Request("http://localhost/api/reports/export?view=received"))).status).toBe(403);
    await signInAs(await makeUser("VIEWER"));
    expect((await exportRoute(new Request("http://localhost/api/reports/export?view=received"))).status).toBe(200);
  });
});

describe("sessions", () => {
  it("login returns the role name, records lastLoginAt and issues a working cookie", async () => {
    const staff = await makeUser("ACCOUNTS_STAFF", "staff@example.com", { name: "Priya Singh" });
    const res = await loginRoute(jsonRequest("/api/auth/login", "POST", { email: "Staff@Example.com", password: "Testpass123" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      user: { name: "Priya Singh", roleName: "Accounts Staff" },
      mustChangePassword: false,
    });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: staff.id } })).lastLoginAt).toBeInstanceOf(Date);
    expect(await getSession()).toMatchObject({ id: staff.id, roleName: "Accounts Staff", roleKey: "ACCOUNTS_STAFF" });
    expect(await prisma.auditLog.count({ where: { action: "LOGIN", actorId: staff.id } })).toBe(1);

    await prisma.user.update({ where: { id: staff.id }, data: { active: false } });
    const inactive = await loginRoute(jsonRequest("/api/auth/login", "POST", { email: "staff@example.com", password: "Testpass123" }));
    expect(inactive.status).toBe(400);
    expect(await inactive.json()).toEqual({ error: "Email or password is incorrect" });
  });

  it("logout revokes the token server-side", async () => {
    const user = await makeUser("VIEWER");
    await signInAs(user);
    const token = currentToken();
    expect(await getSession()).not.toBeNull();
    expect((await logoutRoute()).status).toBe(200);
    expect(currentToken()).toBeUndefined();
    expect(await prisma.auditLog.count({ where: { action: "LOGOUT" } })).toBe(1);
    // A copy of the old cookie no longer works.
    setToken(token);
    expect(await getSession()).toBeNull();
    expect((await listUsersRoute(jsonRequest("/api/users", "GET"))).status).toBe(401);
  });

  it("an admin password reset, a deactivation or a role change ends existing sessions", async () => {
    const admin = await makeUser("SUPER_ADMIN");
    const victims = await Promise.all(
      ["reset", "deactivate", "role"].map((name) => makeUser("ACCOUNTS_STAFF", `${name}@example.com`)),
    );
    const tokens: string[] = [];
    for (const victim of victims) {
      await signInAs(victim);
      tokens.push(currentToken()!);
      expect(await getSession()).not.toBeNull();
    }
    await signInAs(admin);
    await resetPasswordRoute(jsonRequest("/x", "POST", { generate: true }), params({ id: victims[0].id }));
    await patchUserRoute(jsonRequest("/x", "PATCH", { active: false }), params({ id: victims[1].id }));
    await patchUserRoute(jsonRequest("/x", "PATCH", { roleId: (await systemRole("VIEWER")).id }), params({ id: victims[2].id }));
    for (const token of tokens) {
      setToken(token);
      expect(await getSession()).toBeNull();
    }
  });

  it("accepts pre-upgrade tokens without a session version until the version moves", async () => {
    const user = await makeUser("VIEWER");
    const legacy = await new SignJWT({ email: user.email, name: user.name, role: "VIEWER" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(user.id)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(authSecretKey());
    setToken(legacy);
    expect(await getSession()).toMatchObject({ id: user.id, roleName: "Viewer" });
    await prisma.user.update({ where: { id: user.id }, data: { sessionVersion: { increment: 1 } } });
    expect(await getSession()).toBeNull();
  });
});

describe("mustChangePassword", () => {
  it("blocks APIs and pages until the password is changed, then re-issues the session", async () => {
    const user = await makeUser("SUPER_ADMIN", "fresh@example.com", { mustChangePassword: true });
    await signInAs(user);
    const oldToken = currentToken();

    const blocked = await listUsersRoute(jsonRequest("/api/users", "GET"));
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toEqual({ error: "Change your password to continue" });
    const blockedWrite = await createConsultantRoute(
      jsonRequest("/api/consultants", "POST", { name: "X Y", phone: "+1 416 555 0100", email: "x@example.com", currency: "USD" }),
    );
    expect(blockedWrite.status).toBe(403);

    expect(await redirectTarget(requirePageUser())).toBe("/account/password");
    expect(await redirectTarget(requirePagePermission("dashboard:view"))).toBe("/account/password");
    await expect(requirePageUser({ allowPasswordChange: true })).resolves.toMatchObject({ mustChangePassword: true });

    const wrong = await accountPasswordRoute(
      jsonRequest("/api/account/password", "POST", { currentPassword: "Wrongpass123", newPassword: "Brandnew1234" }),
    );
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toEqual({ error: "Your current password is incorrect" });
    const same = await accountPasswordRoute(
      jsonRequest("/api/account/password", "POST", { currentPassword: "Testpass123", newPassword: "Testpass123" }),
    );
    expect(same.status).toBe(400);
    const weak = await accountPasswordRoute(
      jsonRequest("/api/account/password", "POST", { currentPassword: "Testpass123", newPassword: "nodigitshere" }),
    );
    expect(await weak.json()).toEqual({ error: "Password must include a number" });

    const changed = await accountPasswordRoute(
      jsonRequest("/api/account/password", "POST", { currentPassword: "Testpass123", newPassword: "Brandnew1234" }),
    );
    expect(changed.status).toBe(200);
    expect(currentToken()).not.toBe(oldToken);
    expect((await listUsersRoute(jsonRequest("/api/users", "GET"))).status).toBe(200);
    expect(await requirePageUser()).toMatchObject({ id: user.id, mustChangePassword: false });

    setToken(oldToken);
    expect(await getSession()).toBeNull();
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "PASSWORD_CHANGE" } });
    expect(JSON.stringify(audit)).not.toMatch(/Brandnew1234|Testpass123/);
  });

  it("still allows logout while a change is pending", async () => {
    const user = await makeUser("VIEWER", "pending@example.com", { mustChangePassword: true });
    await signInAs(user);
    expect((await logoutRoute()).status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).sessionVersion).toBe(1);
  });

  it("rate limits guesses of the current password", async () => {
    const user = await makeUser("VIEWER", "guess@example.com");
    await signInAs(user);
    for (let i = 0; i < 8; i += 1) {
      await accountPasswordRoute(jsonRequest("/x", "POST", { currentPassword: `Wrong${i}pass123`, newPassword: "Brandnew1234" }));
    }
    const blocked = await accountPasswordRoute(jsonRequest("/x", "POST", { currentPassword: "Testpass123", newPassword: "Brandnew1234" }));
    expect(blocked.status).toBe(400);
    expect(((await blocked.json()) as { error: string }).error).toMatch(/Too many/);
  });
});

describe("page permission redirects", () => {
  it("sends users without the page's permission to the first page they can open", async () => {
    await signInAs(await makeUser({ roleId: (await makeRole("Reports only", ["report:view"])).id }, "reports@example.com"));
    expect(await redirectTarget(requirePagePermission("dashboard:view"))).toBe("/reports");
    await expect(requirePagePermission("report:view")).resolves.toMatchObject({ roleName: "Reports only" });
    await signInAs(await makeUser({ roleId: (await makeRole("Nothing", [])).id }, "nothing@example.com"));
    expect(await redirectTarget(requirePagePermission("dashboard:view"))).toBe("/account/password");
  });
});
