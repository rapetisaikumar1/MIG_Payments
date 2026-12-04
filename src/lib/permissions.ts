import { ForbiddenError, ValidationError } from "@/lib/errors";

// Permission ids. Stored as text in "Role"."permissions", so never rename one without a
// data migration. Adding a new id is safe: Super Admin gets it automatically (computed
// below), every other role gets it only when someone grants it.
export type Action =
  | "dashboard:view"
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
  | "payment:verify_own"
  | "payment_method:manage"
  | "currency:manage"
  | "report:view"
  | "report:export"
  | "audit:view"
  | "user:view"
  | "user:manage"
  | "role:view"
  | "role:manage"
  | "sync:run";

/**
 * Every permission, in catalog order. This order is also the canonical storage order.
 * Inserting a new id anywhere is safe: stored lists are filtered and re-sorted into this
 * order when read (effectivePermissions) and when saved (normalizePermissions).
 */
export const ALL_ACTIONS: readonly Action[] = [
  "dashboard:view",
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
  "payment:verify_own",
  "payment_method:manage",
  "currency:manage",
  "report:view",
  "report:export",
  "audit:view",
  "user:view",
  "user:manage",
  "role:view",
  "role:manage",
  "sync:run",
];

const ACTION_SET: ReadonlySet<string> = new Set(ALL_ACTIONS);

export function isAction(value: unknown): value is Action {
  return typeof value === "string" && ACTION_SET.has(value);
}

export type PermissionInfo = { action: Action; label: string; description: string };
export type PermissionModule = {
  key: string;
  label: string;
  description?: string;
  actions: PermissionInfo[];
};

/** Catalog for the role editor: modules in display order, each with its permissions. */
export const PERMISSION_MODULES: readonly PermissionModule[] = [
  {
    key: "dashboard",
    label: "Dashboard",
    description: "The overview and the monthly instalment list.",
    actions: [{ action: "dashboard:view", label: "View", description: "See the overview and this month's instalments." }],
  },
  {
    key: "consultants",
    label: "Consultants",
    description: "Consultant records and their payment history.",
    actions: [
      { action: "consultant:view", label: "View", description: "See consultants, their plans and payment history." },
      { action: "consultant:create", label: "Create", description: "Add new consultants." },
      { action: "consultant:edit", label: "Edit", description: "Change consultant details." },
      { action: "consultant:archive", label: "Delete / archive", description: "Archive or restore consultants." },
    ],
  },
  {
    key: "plans",
    label: "Payment plans",
    description: "Instalment schedules for each placement.",
    actions: [
      { action: "plan:create", label: "Create", description: "Create payment plans." },
      { action: "plan:edit", label: "Edit", description: "Change plan details, amounts and due dates." },
      { action: "plan:delete", label: "Delete", description: "Delete payment plans." },
      { action: "plan:close", label: "Close early", description: "Close a plan before it is paid in full." },
      { action: "plan:reopen", label: "Reopen", description: "Reopen a plan that was closed early." },
    ],
  },
  {
    key: "payments",
    label: "Payments",
    description: "Recording received payments and confirming them.",
    actions: [
      {
        action: "payment:record",
        label: "Manage payments",
        description: "Record and edit received payments and attach proof.",
      },
      { action: "payment:verify", label: "Verify payments", description: "Confirm or reject payments recorded by others." },
      {
        action: "payment:verify_own",
        label: "Confirm own payments",
        description: "Confirm payments they recorded themselves.",
      },
    ],
  },
  {
    key: "payment_methods",
    label: "Payment methods",
    description: "The choices in the payment Method dropdown.",
    actions: [
      {
        action: "payment_method:manage",
        label: "Manage payment methods",
        description: "Add, rename, reorder, turn off and delete payment methods.",
      },
    ],
  },
  {
    key: "currencies",
    label: "Currencies",
    description: "The currencies offered for actual payment entries.",
    actions: [
      {
        action: "currency:manage",
        label: "Manage currencies",
        description: "Add, rename, turn off and turn on currencies.",
      },
    ],
  },
  {
    key: "reports",
    label: "Reports",
    actions: [
      { action: "report:view", label: "View", description: "Run reports in the app." },
      { action: "report:export", label: "Export reports", description: "Download reports as CSV." },
    ],
  },
  {
    key: "audit",
    label: "Audit log",
    actions: [{ action: "audit:view", label: "View", description: "See who changed what and when." }],
  },
  {
    key: "users",
    label: "Users",
    actions: [
      { action: "user:view", label: "View", description: "See the list of users and their roles." },
      {
        action: "user:manage",
        label: "Manage users",
        description: "Create users, change their roles, reset passwords and deactivate accounts.",
      },
    ],
  },
  {
    key: "roles",
    label: "Roles",
    actions: [
      { action: "role:view", label: "View", description: "See roles and their permissions." },
      { action: "role:manage", label: "Manage roles", description: "Create, edit and delete roles." },
    ],
  },
  {
    key: "sync",
    label: "Google Sync",
    actions: [
      {
        action: "sync:run",
        label: "Manage Google Sync",
        description: "See sync status, run a full sync and back up to Google.",
      },
    ],
  },
];

/**
 * Permissions that come with another permission. Granting the key grants the values
 * too (normalizePermissions adds them), so a role can never hold an action without the
 * access it needs to reach it.
 */
export const IMPLIED_PERMISSIONS: Readonly<Partial<Record<Action, readonly Action[]>>> = {
  "consultant:create": ["consultant:view"],
  "consultant:edit": ["consultant:view"],
  "consultant:archive": ["consultant:view"],
  "plan:create": ["consultant:view"],
  "plan:edit": ["consultant:view"],
  "plan:delete": ["consultant:view"],
  "plan:close": ["consultant:view"],
  "plan:reopen": ["consultant:view"],
  "payment:record": ["consultant:view"],
  "payment:verify": ["consultant:view"],
  "payment:verify_own": ["payment:verify", "consultant:view"],
  "report:export": ["report:view"],
  "user:manage": ["user:view"],
  "role:manage": ["role:view"],
};

function withImplied(actions: Iterable<Action>): Action[] {
  const set = new Set<Action>();
  const queue = [...actions];
  while (queue.length) {
    const action = queue.pop()!;
    if (set.has(action)) continue;
    set.add(action);
    queue.push(...(IMPLIED_PERMISSIONS[action] ?? []));
  }
  return ALL_ACTIONS.filter((action) => set.has(action));
}

/**
 * Validates a permission list from user input: rejects unknown ids, removes duplicates,
 * adds implied permissions and returns them in catalog order.
 */
export function normalizePermissions(list: readonly unknown[]): Action[] {
  const unknown = list.filter((item) => !isAction(item));
  if (unknown.length) {
    throw new ValidationError(`Unknown permission: ${unknown.map(String).join(", ")}`);
  }
  return withImplied(list as Action[]);
}

export const SUPER_ADMIN_ROLE_KEY = "SUPER_ADMIN";
export const SYSTEM_ROLE_KEYS = ["SUPER_ADMIN", "ADMIN", "ACCOUNTS_STAFF", "VIEWER"] as const;
export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];

/**
 * The system roles as the rbac_roles migration creates them (fixed ids). Admin, Accounts
 * Staff and Viewer reproduce the previous fixed matrix (Accounts Manager -> Admin) and can
 * be edited afterwards; Super Admin always has every permission.
 */
export const SYSTEM_ROLE_DEFAULTS: Readonly<
  Record<SystemRoleKey, { id: string; name: string; description: string; permissions: readonly Action[] }>
> = {
  SUPER_ADMIN: {
    id: "role_super_admin",
    name: "Super Admin",
    description: "Complete access, including user and role management.",
    permissions: ALL_ACTIONS,
  },
  ADMIN: {
    id: "role_admin",
    name: "Admin",
    description: "Manages day-to-day operations within assigned permissions.",
    permissions: [
      "dashboard:view",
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
      "report:export",
      "audit:view",
      "sync:run",
    ],
  },
  ACCOUNTS_STAFF: {
    id: "role_accounts_staff",
    name: "Accounts Staff",
    description: "Records payments and attaches proof. Cannot confirm payments or change plans.",
    permissions: ["dashboard:view", "consultant:view", "payment:record", "report:view", "report:export"],
  },
  VIEWER: {
    id: "role_viewer",
    name: "Viewer",
    description: "Read-only access to authorized modules.",
    permissions: ["dashboard:view", "consultant:view", "report:view", "report:export"],
  },
};

/**
 * What a stored role actually grants. Super Admin always gets every permission (so new
 * permissions apply to it automatically). Unknown ids left in the database by an older
 * or newer release are ignored rather than trusted.
 */
export function effectivePermissions(role: { key: string | null; permissions: readonly string[] }): Action[] {
  if (role.key === SUPER_ADMIN_ROLE_KEY) return [...ALL_ACTIONS];
  return withImplied(role.permissions.filter(isAction));
}

export type PermissionSubject = { permissions: readonly Action[] };

export function can(subject: PermissionSubject, action: Action): boolean {
  return subject.permissions.includes(action);
}

export function assertCan(subject: PermissionSubject, action: Action): void {
  if (!can(subject, action)) {
    throw new ForbiddenError("You do not have permission to do that");
  }
}

/** True when every permission in `needed` is held by `subject`. */
export function holdsAll(subject: PermissionSubject, needed: readonly Action[]): boolean {
  return needed.every((action) => subject.permissions.includes(action));
}

/**
 * Pages in the order a user should land on them, with the permission each needs.
 * The account page needs no permission, so everyone has somewhere to go.
 */
const PAGE_ACCESS: readonly { path: string; action: Action }[] = [
  { path: "/", action: "dashboard:view" },
  { path: "/consultants", action: "consultant:view" },
  { path: "/reports", action: "report:view" },
  { path: "/verification", action: "payment:verify" },
  { path: "/audit", action: "audit:view" },
  { path: "/users", action: "user:view" },
  { path: "/roles", action: "role:view" },
  { path: "/sync", action: "sync:run" },
  { path: "/payment-methods", action: "payment_method:manage" },
  { path: "/currencies", action: "currency:manage" },
];
export const ACCOUNT_PATH = "/account/password";

/** First page this user may open; used as the redirect target when a page is not allowed. */
export function homePathFor(subject: PermissionSubject): string {
  return PAGE_ACCESS.find((page) => can(subject, page.action))?.path ?? ACCOUNT_PATH;
}

/**
 * Whoever recorded a payment normally cannot confirm it themselves. Roles with
 * "payment:verify_own" can; setting ALLOW_MANAGER_SELF_VERIFICATION=true lifts the
 * rule for everyone who can verify payments.
 */
export function allowManagerSelfVerification(): boolean {
  return process.env.ALLOW_MANAGER_SELF_VERIFICATION === "true";
}

export function canConfirmOwnPayments(subject: PermissionSubject): boolean {
  return can(subject, "payment:verify_own") || allowManagerSelfVerification();
}
