import { describe, expect, it } from "vitest";
import { ForbiddenError } from "@/lib/errors";
import { assertCan, can, type Action } from "@/lib/permissions";

const denied: Record<string, Action[]> = {
  ACCOUNTS_MANAGER: ["user:manage", "plan:reopen"],
  ACCOUNTS_STAFF: [
    "user:manage",
    "consultant:create",
    "consultant:edit",
    "consultant:archive",
    "plan:create",
    "plan:edit",
    "plan:delete",
    "plan:close",
    "plan:reopen",
    "payment:verify",
    "audit:view",
    "sync:run",
  ],
  VIEWER: [
    "user:manage",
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
    "audit:view",
    "sync:run",
  ],
};

describe("RBAC matrix", () => {
  it("lets admins do everything and keeps viewers read-only", () => {
    expect(can("ADMIN", "user:manage")).toBe(true);
    expect(can("ADMIN", "plan:edit")).toBe(true);
    expect(can("ADMIN", "payment:record")).toBe(true);
    expect(can("VIEWER", "report:view")).toBe(true);
    expect(can("VIEWER", "consultant:view")).toBe(true);
    expect(can("VIEWER", "payment:record")).toBe(false);
    expect(can("ACCOUNTS_STAFF", "payment:record")).toBe(true);
    expect(can("ACCOUNTS_STAFF", "plan:edit")).toBe(false);
    expect(can("ACCOUNTS_MANAGER", "plan:edit")).toBe(true);
    expect(can("ACCOUNTS_MANAGER", "payment:verify")).toBe(true);
    expect(can("ACCOUNTS_MANAGER", "plan:close")).toBe(true);
    expect(can("ACCOUNTS_MANAGER", "plan:reopen")).toBe(false);
    expect(can("ADMIN", "plan:reopen")).toBe(true);
    expect(can("ACCOUNTS_STAFF", "payment:verify")).toBe(false);
    expect(can("ADMIN", "payment:verify")).toBe(true);
    expect(can("ACCOUNTS_MANAGER", "user:manage")).toBe(false);
  });

  it("throws on the server when a role is not allowed", () => {
    expect(() => assertCan("ACCOUNTS_STAFF", "plan:delete")).toThrow(ForbiddenError);
    expect(() => assertCan("VIEWER", "payment:record")).toThrow(ForbiddenError);
    expect(() => assertCan("ACCOUNTS_MANAGER", "consultant:create")).not.toThrow();
  });

  it("covers the denied actions for each non-admin role", () => {
    for (const [role, actions] of Object.entries(denied)) {
      for (const action of actions) {
        expect(can(role as "VIEWER", action)).toBe(false);
      }
    }
    expect(can("ACCOUNTS_STAFF", "report:view")).toBe(true);
    expect(can("VIEWER", "report:view")).toBe(true);
  });
});
