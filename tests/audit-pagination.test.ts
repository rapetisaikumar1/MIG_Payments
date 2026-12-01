import { describe, expect, it } from "vitest";
import {
  AUDIT_PAGE_SIZE,
  auditPageCount,
  auditPageRedirect,
  parseAuditPage,
} from "@/app/(app)/audit/pagination";

describe("audit log pagination", () => {
  it("reads ?page= leniently: missing, invalid or below 1 means page 1", () => {
    expect(parseAuditPage(undefined)).toBe(1);
    expect(parseAuditPage("abc")).toBe(1);
    expect(parseAuditPage("0")).toBe(1);
    expect(parseAuditPage("-5")).toBe(1);
    expect(parseAuditPage("1.9")).toBe(1);
    expect(parseAuditPage("3")).toBe(3);
  });

  it("always has at least one page", () => {
    expect(auditPageCount(0)).toBe(1);
    expect(auditPageCount(AUDIT_PAGE_SIZE)).toBe(1);
    expect(auditPageCount(AUDIT_PAGE_SIZE + 1)).toBe(2);
  });

  // Regression: /audit?page=999 rendered "Page 999 of 11" with an empty list and a
  // Previous link to page 998 (also empty). It now redirects to the last page.
  it("sends pages past the end to the last page", () => {
    const total = AUDIT_PAGE_SIZE * 10 + 29; // 11 pages
    expect(auditPageRedirect(999, total)).toBe(11);
    expect(auditPageRedirect(99_999_999_999, total)).toBe(11);
    expect(auditPageRedirect(12, total)).toBe(11);
    expect(auditPageRedirect(11, total)).toBeNull();
    expect(auditPageRedirect(1, total)).toBeNull();
    expect(auditPageRedirect(2, 0)).toBe(1);
    expect(auditPageRedirect(1, 0)).toBeNull();
  });
});
