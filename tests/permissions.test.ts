import { describe, expect, it } from "vitest";
import { ForbiddenError, ValidationError } from "@/lib/errors";
import {
  ALL_ACTIONS,
  assertCan,
  can,
  effectivePermissions,
  homePathFor,
  normalizePermissions,
  PERMISSION_MODULES,
  SYSTEM_ROLE_DEFAULTS,
  type Action,
} from "@/lib/permissions";

const subject = (permissions: Action[]) => ({ permissions });
const systemRole = (key: keyof typeof SYSTEM_ROLE_DEFAULTS) =>
  subject(effectivePermissions({ key, permissions: [...SYSTEM_ROLE_DEFAULTS[key].permissions] }));

// The fixed matrix this release replaces, verbatim (old enum role -> allowed actions).
const OLD_ACTIONS = [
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
] as const;
const OLD_MATRIX: Record<string, readonly (typeof OLD_ACTIONS)[number][]> = {
  ADMIN: OLD_ACTIONS,
  ACCOUNTS_MANAGER: [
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
  ],
  ACCOUNTS_STAFF: ["consultant:view", "payment:record", "report:view"],
  VIEWER: ["consultant:view", "report:view"],
};
const OLD_TO_NEW = {
  ADMIN: "SUPER_ADMIN",
  ACCOUNTS_MANAGER: "ADMIN",
  ACCOUNTS_STAFF: "ACCOUNTS_STAFF",
  VIEWER: "VIEWER",
} as const;

describe("permission catalog", () => {
  it("lists every permission exactly once, in ALL_ACTIONS order", () => {
    const fromModules = PERMISSION_MODULES.flatMap((module) => module.actions.map((item) => item.action));
    expect(fromModules).toEqual([...ALL_ACTIONS]);
    expect(new Set(fromModules).size).toBe(ALL_ACTIONS.length);
    expect(ALL_ACTIONS).toHaveLength(23);
  });

  it("orders the modules for the role editor and labels the special permissions", () => {
    expect(PERMISSION_MODULES.map((module) => module.label)).toEqual([
      "Dashboard",
      "Consultants",
      "Payment plans",
      "Payments",
      "Accounts",
      "Currencies",
      "Reports",
      "Audit log",
      "Users",
      "Roles",
      "Google Sync",
    ]);
    const label = (action: Action) =>
      PERMISSION_MODULES.flatMap((module) => module.actions).find((item) => item.action === action)?.label;
    expect(label("consultant:archive")).toBe("Delete / archive");
    expect(label("payment:record")).toBe("Manage payments");
    expect(label("payment:verify")).toBe("Verify payments");
    expect(label("payment:verify_own")).toBe("Confirm own payments");
    expect(label("report:export")).toBe("Export reports");
    expect(label("user:manage")).toBe("Manage users");
    expect(label("role:manage")).toBe("Manage roles");
    expect(label("sync:run")).toBe("Manage Google Sync");
    expect(label("payment_method:manage")).toBe("Manage accounts");
    const accounts = PERMISSION_MODULES.find((module) => module.actions.some((item) => item.action === "payment_method:manage"));
    expect(accounts).toMatchObject({ label: "Accounts", description: "The accounts payments are received into." });
    expect(accounts?.actions).toEqual([
      {
        action: "payment_method:manage",
        label: "Manage accounts",
        description: "Add, rename, reorder, turn off and delete accounts.",
      },
    ]);
    expect(label("currency:manage")).toBe("Manage currencies");
    for (const item of PERMISSION_MODULES.flatMap((module) => module.actions)) {
      expect(item.description.length).toBeGreaterThan(5);
    }
  });
});

describe("normalizePermissions", () => {
  it("adds implied permissions, removes duplicates and sorts into catalog order", () => {
    expect(normalizePermissions(["plan:edit"])).toEqual(["consultant:view", "plan:edit"]);
    expect(normalizePermissions(["report:export", "report:export"])).toEqual(["report:view", "report:export"]);
    expect(normalizePermissions(["user:manage"])).toEqual(["user:view", "user:manage"]);
    expect(normalizePermissions(["role:manage"])).toEqual(["role:view", "role:manage"]);
    expect(normalizePermissions(["payment:verify_own"])).toEqual([
      "consultant:view",
      "payment:verify",
      "payment:verify_own",
    ]);
    expect(normalizePermissions(["sync:run", "dashboard:view"])).toEqual(["dashboard:view", "sync:run"]);
    expect(normalizePermissions([])).toEqual([]);
  });

  it("makes every consultant, plan and payment action imply consultant:view", () => {
    const scoped = ALL_ACTIONS.filter((action) => /^(consultant|plan|payment):/.test(action));
    for (const action of scoped) expect(normalizePermissions([action])).toContain("consultant:view");
    expect(normalizePermissions(["audit:view"])).toEqual(["audit:view"]);
  });

  it("rejects unknown ids", () => {
    expect(() => normalizePermissions(["user:manage", "user:delete"])).toThrow(ValidationError);
    expect(() => normalizePermissions(["user:delete"])).toThrow(/user:delete/);
    expect(() => normalizePermissions([42])).toThrow(ValidationError);
  });
});

describe("effective permissions", () => {
  it("always gives Super Admin every permission, whatever is stored", () => {
    expect(effectivePermissions({ key: "SUPER_ADMIN", permissions: [] })).toEqual([...ALL_ACTIONS]);
  });

  it("ignores unknown stored ids and applies implications for other roles", () => {
    expect(effectivePermissions({ key: null, permissions: ["bogus", "plan:close"] })).toEqual([
      "consultant:view",
      "plan:close",
    ]);
  });

  it("can and assertCan read the subject's permission list", () => {
    expect(can(subject(["report:view"]), "report:view")).toBe(true);
    expect(can(subject(["report:view"]), "report:export")).toBe(false);
    expect(() => assertCan(subject([]), "plan:delete")).toThrow(ForbiddenError);
    expect(() => assertCan(subject(["plan:delete"]), "plan:delete")).not.toThrow();
  });
});

describe("default system roles", () => {
  it("reproduce the previous fixed matrix exactly", () => {
    for (const [oldRole, newKey] of Object.entries(OLD_TO_NEW)) {
      const role = systemRole(newKey);
      for (const action of OLD_ACTIONS) {
        const expected = action === "user:manage" ? OLD_MATRIX[oldRole].includes("user:manage") : OLD_MATRIX[oldRole].includes(action);
        expect([oldRole, action, can(role, action)]).toEqual([oldRole, action, expected]);
      }
      // Export used to need report:view; everyone who could view reports can still export.
      expect(can(role, "report:export")).toBe(OLD_MATRIX[oldRole].includes("report:view"));
      // Everyone could open the dashboard before.
      expect(can(role, "dashboard:view")).toBe(true);
      // Admins could confirm their own payments; managers could not (without the env flag).
      expect(can(role, "payment:verify_own")).toBe(oldRole === "ADMIN");
      // Users and roles pages were admin-only.
      for (const action of ["user:view", "role:view", "role:manage"] as const) {
        expect(can(role, action)).toBe(oldRole === "ADMIN");
      }
    }
  });

  it("stores already-normalized permission lists", () => {
    for (const role of Object.values(SYSTEM_ROLE_DEFAULTS)) {
      expect(normalizePermissions([...role.permissions])).toEqual([...role.permissions]);
    }
  });
});

describe("homePathFor", () => {
  it("picks the first page the user may open, falling back to the account page", () => {
    expect(homePathFor(subject(["dashboard:view", "consultant:view"]))).toBe("/");
    expect(homePathFor(subject(["consultant:view"]))).toBe("/consultants");
    expect(homePathFor(subject(["report:view"]))).toBe("/reports");
    expect(homePathFor(subject(["sync:run"]))).toBe("/sync");
    expect(homePathFor(subject(["payment_method:manage"]))).toBe("/accounts");
    expect(homePathFor(subject(["currency:manage"]))).toBe("/currencies");
    expect(homePathFor(subject([]))).toBe("/account/password");
  });
});
