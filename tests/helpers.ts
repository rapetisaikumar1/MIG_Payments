import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { signSessionToken } from "@/lib/jwt";
import { SYSTEM_ROLE_DEFAULTS, SYSTEM_ROLE_KEYS, type SystemRoleKey } from "@/lib/permissions";
import { sessionUserSelect, toSessionUser, type SessionUser } from "@/lib/session-user";

export const TEST_PASSWORD = "Testpass123";

export type TestUser = SessionUser & { sessionVersion: number; active: boolean };

/**
 * Empties every data table and puts the roles back to the migration's state: custom roles
 * deleted, system roles restored to their default name/description/permissions. Payment
 * methods are restored to the migration's seven defaults, currencies (for actual payment
 * entries) to the actual_payments migration's five.
 * TRUNCATE skips row triggers, so the last-Super-Admin guard does not get in the way.
 */
export async function resetDb() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE "ActualPayment", "PaymentProof", "AuditLog", "SyncJob", "Instalment", "PaymentPlan", "Consultant", "User", "SyncState", "LoginAttempt" RESTART IDENTITY CASCADE`,
  );
  await prisma.role.deleteMany({ where: { key: null } });
  for (const key of SYSTEM_ROLE_KEYS) {
    const role = SYSTEM_ROLE_DEFAULTS[key];
    await prisma.role.update({
      where: { key },
      data: { name: role.name, description: role.description, permissions: [...role.permissions] },
    });
  }
  // Payment methods back to the list the payment_methods migration inserts.
  await prisma.paymentMethod.deleteMany({});
  await prisma.paymentMethod.createMany({
    data: DEFAULT_PAYMENT_METHODS.map((method, index) => ({ ...method, active: true, sortOrder: (index + 1) * 10 })),
  });
  // Currencies back to the list the actual_payments migration inserts.
  await prisma.paymentCurrency.deleteMany({});
  await prisma.paymentCurrency.createMany({
    data: DEFAULT_CURRENCIES.map((currency, index) => ({ ...currency, active: true, sortOrder: (index + 1) * 10 })),
  });
}

/** The currencies the actual_payments migration inserts, in order. */
export const DEFAULT_CURRENCIES = [
  { id: "cur_usd", code: "USD", name: "US dollar" },
  { id: "cur_cad", code: "CAD", name: "Canadian dollar" },
  { id: "cur_inr", code: "INR", name: "Indian rupee" },
  { id: "cur_eur", code: "EUR", name: "Euro" },
  { id: "cur_gbp", code: "GBP", name: "British pound" },
] as const;

/** The payment methods the payment_methods migration inserts, in order. */
export const DEFAULT_PAYMENT_METHODS = [
  { id: "pm_eft", name: "EFT" },
  { id: "pm_wire", name: "Wire" },
  { id: "pm_cheque", name: "Cheque" },
  { id: "pm_bank_transfer", name: "Bank transfer" },
  { id: "pm_interac", name: "Interac" },
  { id: "pm_cash", name: "Cash" },
  { id: "pm_other", name: "Other" },
] as const;

export async function systemRole(key: SystemRoleKey) {
  return prisma.role.findUniqueOrThrow({ where: { key } });
}

export async function loadTestUser(id: string): Promise<TestUser> {
  const row = await prisma.user.findUniqueOrThrow({ where: { id }, select: sessionUserSelect });
  return { ...toSessionUser(row), sessionVersion: row.sessionVersion, active: row.active };
}

/** Creates a user holding a system role (by key) or any role (by id). */
export async function makeUser(
  role: SystemRoleKey | { roleId: string },
  email = `${typeof role === "string" ? role.toLowerCase() : role.roleId}@example.com`,
  options: { active?: boolean; mustChangePassword?: boolean; password?: string; name?: string } = {},
): Promise<TestUser> {
  const roleId = typeof role === "string" ? (await systemRole(role)).id : role.roleId;
  const user = await prisma.user.create({
    data: {
      email,
      name: options.name ?? (typeof role === "string" ? role : "Custom"),
      roleId,
      active: options.active ?? true,
      mustChangePassword: options.mustChangePassword ?? false,
      passwordHash: await bcrypt.hash(options.password ?? TEST_PASSWORD, 4),
    },
  });
  return loadTestUser(user.id);
}

/** A custom role with exactly these permissions (stored as given). */
export async function makeRole(name: string, permissions: string[]) {
  return prisma.role.create({ data: { name, permissions } });
}

/** The SessionUser a service sees for this user (drops test-only fields). */
export function asActor(user: TestUser | SessionUser): SessionUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    roleId: user.roleId,
    roleKey: user.roleKey,
    roleName: user.roleName,
    isSuperAdmin: user.isSuperAdmin,
    permissions: user.permissions,
    mustChangePassword: user.mustChangePassword,
  };
}

/** Signs a session cookie value for the user's current session version. */
export async function tokenFor(user: { id: string }) {
  const { sessionVersion } = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { sessionVersion: true } });
  return signSessionToken({ id: user.id, sessionVersion });
}

/** Makes the mocked next/headers cookie jar carry this user's session (or none). */
export async function signInAs(user: { id: string } | null) {
  (globalThis as { __migToken?: string }).__migToken = user ? await tokenFor(user) : undefined;
}

export function setToken(token: string | undefined) {
  (globalThis as { __migToken?: string }).__migToken = token;
}

export function jsonRequest(url: string, method: string, body?: unknown) {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export function params<T extends Record<string, string>>(value: T) {
  return { params: Promise.resolve(value) };
}
