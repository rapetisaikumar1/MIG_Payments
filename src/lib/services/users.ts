import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { assertCan } from "@/lib/permissions";
import type { SessionUser } from "@/lib/session";
import { userCreateSchema, userUpdateSchema } from "@/lib/validators";
import { writeAudit } from "@/lib/audit";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { ROLE_LABELS } from "@/lib/permissions";

const BCRYPT_ROUNDS = 12;

function publicUser(user: {
  id: string;
  email: string;
  name: string;
  role: SessionUser["role"];
  active: boolean;
  createdAt: Date;
}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    active: user.active,
    createdAt: user.createdAt.toISOString(),
  };
}

export async function createUser(actor: SessionUser, input: unknown) {
  assertCan(actor.role, "user:manage");
  const data = userCreateSchema.parse(input);
  const email = data.email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new ValidationError("Someone with that email already has an account");
  const passwordHash = await bcrypt.hash(data.password, BCRYPT_ROUNDS);
  const created = await prisma.user.create({
    data: {
      name: data.name,
      email,
      role: data.role,
      passwordHash,
      invitedById: actor.id,
    },
  });
  await writeAudit({
    actor,
    action: "CREATE",
    entityType: "User",
    entityId: created.id,
    summary: `Invited ${created.email} as ${ROLE_LABELS[created.role]}`,
    after: { email: created.email, name: created.name, role: created.role },
  });
  return publicUser(created);
}

export async function updateUser(actor: SessionUser, id: string, input: unknown) {
  assertCan(actor.role, "user:manage");
  const data = userUpdateSchema.parse(input);
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("User not found");

  if (actor.id === id && data.active === false) {
    throw new ValidationError("You cannot deactivate your own account");
  }
  if (actor.id === id && data.role && data.role !== "ADMIN") {
    throw new ValidationError("You cannot remove your own admin access");
  }
  if (existing.role === "ADMIN" && (data.role && data.role !== "ADMIN" || data.active === false)) {
    const otherAdmins = await prisma.user.count({
      where: { role: "ADMIN", active: true, NOT: { id } },
    });
    if (otherAdmins === 0) {
      throw new ValidationError("Keep at least one active admin");
    }
  }

  const password = data.password?.trim();
  const updated = await prisma.user.update({
    where: { id },
    data: {
      name: data.name,
      role: data.role,
      active: data.active,
      passwordHash: password ? await bcrypt.hash(password, BCRYPT_ROUNDS) : undefined,
    },
  });
  await writeAudit({
    actor,
    action: "UPDATE",
    entityType: "User",
    entityId: id,
    summary: `Updated account ${updated.email}`,
    before: { name: existing.name, role: existing.role, active: existing.active },
    after: { name: updated.name, role: updated.role, active: updated.active, passwordReset: Boolean(password) },
  });
  return publicUser(updated);
}

export async function authenticate(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
  if (!user || !user.active) return null;
  const match = await bcrypt.compare(password, user.passwordHash);
  if (!match) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  } satisfies SessionUser;
}
