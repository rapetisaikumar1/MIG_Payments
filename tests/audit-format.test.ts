import { describe, expect, it } from "vitest";
import {
  LONG_SUMMARY,
  auditChangeRows,
  formatAuditValue,
  humanizeField,
  isLongSummary,
  summarizeChanges,
} from "@/lib/audit-format";
import { formatTimestamp } from "@/lib/dates";

describe("humanizeField", () => {
  it("turns stored keys into sentence-case labels", () => {
    expect(humanizeField("amountReceivedCents")).toBe("Amount received");
    expect(humanizeField("totalAmountCents")).toBe("Total amount");
    expect(humanizeField("dueDate")).toBe("Due date");
    expect(humanizeField("roleId")).toBe("Role");
    expect(humanizeField("isActive")).toBe("Active");
    expect(humanizeField("active")).toBe("Active");
    expect(humanizeField("mustChangePassword")).toBe("Must change password");
    expect(humanizeField("verificationStatus")).toBe("Verification status");
    expect(humanizeField("closure_date")).toBe("Closure date");
    expect(humanizeField("driveUrls")).toBe("Drive URLs");
    expect(humanizeField("proofIds")).toBe("Proof IDs");
  });

  it("keeps a lone suffix word instead of returning nothing", () => {
    expect(humanizeField("id")).toBe("ID");
    expect(humanizeField("cents")).toBe("Cents");
  });
});

describe("formatAuditValue", () => {
  it("shows empty values as a dash", () => {
    expect(formatAuditValue("notes", undefined)).toBe("—");
    expect(formatAuditValue("notes", null)).toBe("—");
    expect(formatAuditValue("notes", "")).toBe("—");
  });

  it("formats money keys in units with grouping, other numbers as-is", () => {
    expect(formatAuditValue("amountReceivedCents", 123400)).toBe("1,234.00");
    expect(formatAuditValue("totalAmountCents", 5)).toBe("0.05");
    expect(formatAuditValue("amountReceivedCents", 0)).toBe("0.00");
    expect(formatAuditValue("sequence", 1234)).toBe("1234");
  });

  it("formats booleans, dates and timestamps", () => {
    expect(formatAuditValue("active", true)).toBe("Yes");
    expect(formatAuditValue("archived", false)).toBe("No");
    expect(formatAuditValue("dueDate", "2026-03-05")).toBe("Mar 5, 2026");
    const iso = "2026-03-05T14:30:00.000Z";
    expect(formatAuditValue("createdAt", iso)).toBe(formatTimestamp(new Date(iso)));
    expect(formatAuditValue("notes", "2026-13-45")).toBe("2026-13-45");
  });

  it("joins string lists and falls back to compact JSON", () => {
    expect(formatAuditValue("permissions", ["payment:view", "plan:edit"])).toBe("payment:view, plan:edit");
    expect(formatAuditValue("permissions", [])).toBe("None");
    expect(formatAuditValue("instalments", [{ sequence: 1, dueDate: "2026-01-01" }])).toBe('[{"sequence":1,"dueDate":"2026-01-01"}]');
    expect(formatAuditValue("meta", { a: 1 })).toBe('{"a":1}');
  });

  it("never prints nested secrets inside JSON", () => {
    expect(formatAuditValue("user", { email: "a@b.c", passwordHash: "$2b$xx", token: "t" })).toBe('{"email":"a@b.c"}');
  });

  it("leaves long strings untouched", () => {
    const message = "Backup failed: https://example.com/a ".repeat(10);
    expect(formatAuditValue("message", message)).toBe(message);
  });
});

describe("auditChangeRows", () => {
  it("compares an update field by field, before's keys first", () => {
    const rows = auditChangeRows(
      { amountReceivedCents: 10000, dateReceived: "2026-01-02", method: "Wire", notes: null },
      { amountReceivedCents: 25000, dateReceived: "2026-01-02", method: "Wire", notes: "", verificationStatus: "PENDING" },
    );
    expect(rows.map((row) => row.key)).toEqual(["amountReceivedCents", "dateReceived", "method", "notes", "verificationStatus"]);
    expect(rows.filter((row) => row.changed).map((row) => row.key)).toEqual(["amountReceivedCents", "verificationStatus"]);
    expect(rows[0]).toEqual({ key: "amountReceivedCents", label: "Amount received", before: "100.00", after: "250.00", changed: true });
    expect(rows[4]).toMatchObject({ before: "—", after: "PENDING" });
  });

  it("compares arrays and nested objects deeply", () => {
    const rows = auditChangeRows(
      { permissions: ["a", "b"], meta: { x: 1, y: [1] } },
      { permissions: ["a", "b"], meta: { y: [1], x: 1 } },
    );
    expect(rows.every((row) => !row.changed)).toBe(true);
    expect(auditChangeRows({ permissions: ["a"] }, { permissions: ["a", "b"] })[0].changed).toBe(true);
  });

  it("lists a create or delete without marking anything changed", () => {
    const created = auditChangeRows(null, { name: "Admin", active: true });
    expect(created).toEqual([
      { key: "name", label: "Name", before: undefined, after: "Admin", changed: false },
      { key: "active", label: "Active", before: undefined, after: "Yes", changed: false },
    ]);
    const deleted = auditChangeRows({ label: "Plan A", totalAmountCents: 100 }, null);
    expect(deleted.map((row) => [row.before, row.after])).toEqual([["Plan A", undefined], ["1.00", undefined]]);
  });

  it("drops secret-looking keys but keeps password flags", () => {
    const rows = auditChangeRows(
      { passwordHash: "x", resetToken: "y", apiKey: "z", clientSecret: "s", password: "p", mustChangePassword: false },
      { passwordHash: "x2", mustChangePassword: true, passwordChangedAt: "2026-01-01T00:00:00Z" },
    );
    expect(rows.map((row) => row.key)).toEqual(["mustChangePassword", "passwordChangedAt"]);
  });

  it("collapses non-object payloads to one value row", () => {
    expect(auditChangeRows(["a"], ["a", "b"])).toEqual([{ key: "value", label: "Value", before: "a", after: "a, b", changed: true }]);
    expect(auditChangeRows(null, "done")).toEqual([{ key: "value", label: "Value", before: undefined, after: "done", changed: false }]);
    expect(auditChangeRows({ a: 1 }, 5)[0]).toMatchObject({ key: "value", before: '{"a":1}', after: "5", changed: true });
  });

  it("returns nothing when neither side was stored", () => {
    expect(auditChangeRows(null, null)).toEqual([]);
    expect(auditChangeRows(undefined, undefined)).toEqual([]);
  });
});

describe("summarizeChanges", () => {
  it("counts changed fields for updates and all fields otherwise", () => {
    const update = auditChangeRows({ a: 1, b: 2, c: 3 }, { a: 1, b: 5, c: 4 });
    expect(summarizeChanges(update, true, true)).toBe("2 fields changed");
    expect(summarizeChanges(auditChangeRows({ a: 1, b: 2 }, { a: 1, b: 3 }), true, true)).toBe("1 field changed");
    expect(summarizeChanges(auditChangeRows({ a: 1 }, { a: 1 }), true, true)).toBe("No fields changed");
    const created = auditChangeRows(null, { a: 1, b: 2, c: 3, d: 4, e: 5 });
    expect(summarizeChanges(created, false, true)).toBe("5 fields");
    expect(summarizeChanges(auditChangeRows({ a: 1 }, null), true, false)).toBe("1 field");
  });
});

describe("isLongSummary", () => {
  it("flags summaries past the limit or carrying a URL", () => {
    expect(isLongSummary("Updated plan “Retainer” for Amelia Chen")).toBe(false);
    expect(isLongSummary("x".repeat(LONG_SUMMARY))).toBe(false);
    expect(isLongSummary("x".repeat(LONG_SUMMARY + 1))).toBe(true);
    expect(isLongSummary("Drive backup failed: see https://drive.google.com/x")).toBe(true);
    expect(isLongSummary("Open www.example.com")).toBe(true);
  });
});
