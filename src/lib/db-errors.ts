import { Prisma } from "@prisma/client";
import { ValidationError } from "@/lib/errors";

// Messages raised by the database guards in prisma/migrations/*_rbac_roles. The services
// check the same rules first; these only fire for races or bugs, but should still read well.
export const LAST_SUPER_ADMIN_MESSAGE = "Keep at least one active Super Admin";
export const SYSTEM_ROLE_MESSAGE = "System roles cannot be deleted, and their key cannot change";
export const EMAIL_TAKEN_MESSAGE = "Someone with that email already has an account";
export const ROLE_NAME_TAKEN_MESSAGE = "A role with that name already exists";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Turns a known database constraint/trigger failure into a friendly ValidationError. */
export function toFriendlyDbError(error: unknown): unknown {
  const message = messageOf(error);
  if (message.includes("MIG_LAST_SUPER_ADMIN")) return new ValidationError(LAST_SUPER_ADMIN_MESSAGE);
  if (message.includes("MIG_SYSTEM_ROLE")) return new ValidationError(SYSTEM_ROLE_MESSAGE);
  if (message.includes("Role_name_lower_key")) return new ValidationError(ROLE_NAME_TAKEN_MESSAGE);
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      const target = JSON.stringify(error.meta?.target ?? "");
      if (target.includes("email")) return new ValidationError(EMAIL_TAKEN_MESSAGE);
      if (target.includes("name")) return new ValidationError(ROLE_NAME_TAKEN_MESSAGE);
    }
    if (error.code === "P2003") {
      return new ValidationError("This role is still assigned to users. Move them to another role first.");
    }
  }
  return error;
}

/** Runs a database write and rethrows guard failures as friendly validation errors. */
export async function withFriendlyDbErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw toFriendlyDbError(error);
  }
}
