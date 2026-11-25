import type { Role } from "@prisma/client";
import { ForbiddenError } from "@/lib/errors";

export const ROLES = [
  "ADMIN",
  "ACCOUNTS_MANAGER",
  "ACCOUNTS_STAFF",
  "VIEWER",
] as const satisfies readonly Role[];

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: "Admin",
  ACCOUNTS_MANAGER: "Accounts Manager",
  ACCOUNTS_STAFF: "Accounts Staff",
  VIEWER: "Viewer",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  ADMIN: "Manage the team and every payment record.",
  ACCOUNTS_MANAGER: "Create consultants and plans, record payments, and run reports.",
  ACCOUNTS_STAFF: "Record payments and update the monthly list. Cannot confirm payments, change plan totals, or delete records.",
  VIEWER: "Read-only access to reports and consultant payment history.",
};

export type Action =
  | "user:manage"
  | "consultant:view"
  | "consultant:create"
  | "consultant:edit"
  | "consultant:archive"
  | "plan:create"
  | "plan:edit"
  | "plan:delete"
  | "plan:close"
  | "plan:reopen"
  | "payment:record"
  | "payment:verify"
  | "report:view"
  | "audit:view"
  | "sync:run";

const ALL_ACTIONS: Action[] = [
  "user:manage",
  "consultant:view",
  "consultant:create",
  "consultant:edit",
  "consultant:archive",
  "plan:create",
  "plan:edit",
  "plan:delete",
  "plan:close",
  "plan:reopen",
  "payment:record",
  "payment:verify",
  "report:view",
  "audit:view",
  "sync:run",
];

const MATRIX: Record<Role, ReadonlySet<Action>> = {
  ADMIN: new Set(ALL_ACTIONS),
  ACCOUNTS_MANAGER: new Set<Action>([
    "consultant:view",
    "consultant:create",
    "consultant:edit",
    "consultant:archive",
    "plan:create",
    "plan:edit",
    "plan:delete",
    "plan:close",
    "payment:record",
    "payment:verify",
    "report:view",
    "audit:view",
    "sync:run",
  ]),
  ACCOUNTS_STAFF: new Set<Action>([
    "consultant:view",
    "payment:record",
    "report:view",
  ]),
  VIEWER: new Set<Action>(["consultant:view", "report:view"]),
};

export function can(role: Role, action: Action): boolean {
  return MATRIX[role].has(action);
}

export function assertCan(role: Role, action: Action): void {
  if (!can(role, action)) {
    throw new ForbiddenError("You do not have permission to do that");
  }
}

export function permissionsFor(role: Role): Action[] {
  return ALL_ACTIONS.filter((action) => MATRIX[role].has(action));
}

/** Admins can always confirm their own receipts. Managers can only when this is true. */
export function allowManagerSelfVerification(): boolean {
  return process.env.ALLOW_MANAGER_SELF_VERIFICATION === "true";
}
