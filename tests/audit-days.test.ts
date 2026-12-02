import { describe, expect, it } from "vitest";
import { auditDayKey, formatAuditDay, formatAuditTime, groupByDay } from "@/lib/audit-days";

const TORONTO = "America/Toronto";

describe("auditDayKey", () => {
  it("uses the calendar day in the given time zone, not UTC", () => {
    // 23:30 on Dec 1 in Toronto (EST, UTC-5) is already Dec 2 in UTC.
    expect(auditDayKey(new Date("2026-12-02T04:30:00Z"), TORONTO)).toBe("2026-12-01");
    expect(auditDayKey(new Date("2026-12-02T05:00:00Z"), TORONTO)).toBe("2026-12-02");
    expect(auditDayKey(new Date("2026-12-02T04:30:00Z"), "UTC")).toBe("2026-12-02");
    expect(auditDayKey(new Date("2026-12-01T20:00:00Z"), "Asia/Kolkata")).toBe("2026-12-02");
  });

  it("follows daylight saving time", () => {
    // Summer: EDT (UTC-4), so 03:59Z is still the previous evening and 04:00Z is midnight.
    expect(auditDayKey(new Date("2026-07-01T03:59:00Z"), TORONTO)).toBe("2026-06-30");
    expect(auditDayKey(new Date("2026-07-01T04:00:00Z"), TORONTO)).toBe("2026-07-01");
  });

  it("defaults to the app time zone", () => {
    expect(auditDayKey(new Date("2026-12-02T04:30:00Z"))).toBe(
      auditDayKey(new Date("2026-12-02T04:30:00Z"), process.env.APP_TIMEZONE || TORONTO),
    );
  });
});

describe("formatAuditDay", () => {
  it("names today and yesterday", () => {
    expect(formatAuditDay("2026-12-02", "2026-12-02")).toBe("Today");
    expect(formatAuditDay("2026-12-01", "2026-12-02")).toBe("Yesterday");
  });

  it("handles yesterday across month and year boundaries", () => {
    expect(formatAuditDay("2026-11-30", "2026-12-01")).toBe("Yesterday");
    expect(formatAuditDay("2025-12-31", "2026-01-01")).toBe("Yesterday");
    expect(formatAuditDay("2028-02-29", "2028-03-01")).toBe("Yesterday");
  });

  it("omits the year for earlier days of the same year", () => {
    expect(formatAuditDay("2026-11-30", "2026-12-02")).toBe("Mon, Nov 30");
    expect(formatAuditDay("2026-01-05", "2026-12-02")).toBe("Mon, Jan 5");
  });

  it("shows the year for other years", () => {
    expect(formatAuditDay("2025-12-01", "2026-12-02")).toBe("Mon, Dec 1, 2025");
    expect(formatAuditDay("2025-12-30", "2026-01-01")).toBe("Tue, Dec 30, 2025");
  });

  it("is not fooled by a future day or the same day in another year", () => {
    expect(formatAuditDay("2026-12-03", "2026-12-02")).toBe("Thu, Dec 3");
    expect(formatAuditDay("2025-12-02", "2026-12-02")).toBe("Tue, Dec 2, 2025");
  });
});

describe("formatAuditTime", () => {
  it("formats the clock time in the given time zone with a plain space", () => {
    expect(formatAuditTime(new Date("2026-12-02T21:18:00Z"), TORONTO)).toBe("4:18 PM");
    expect(formatAuditTime(new Date("2026-12-02T05:05:00Z"), TORONTO)).toBe("12:05 AM");
    expect(formatAuditTime(new Date("2026-12-02T21:18:00Z"), "UTC")).toBe("9:18 PM");
  });
});

describe("groupByDay", () => {
  const entry = (id: string, iso: string) => ({ id, createdAt: new Date(iso) });

  it("returns no groups for no entries", () => {
    expect(groupByDay([], TORONTO)).toEqual([]);
  });

  it("groups newest-first entries by local day and keeps their order", () => {
    const entries = [
      entry("a", "2026-12-02T15:00:00Z"), // Dec 2, 10:00
      entry("b", "2026-12-02T05:00:00Z"), // Dec 2, 00:00
      entry("c", "2026-12-02T04:59:00Z"), // Dec 1, 23:59
      entry("d", "2026-12-01T12:00:00Z"), // Dec 1, 07:00
      entry("e", "2025-12-31T23:00:00Z"), // Dec 31 2025, 18:00
    ];
    expect(groupByDay(entries, TORONTO).map((group) => [group.day, group.entries.map((e) => e.id)])).toEqual([
      ["2026-12-02", ["a", "b"]],
      ["2026-12-01", ["c", "d"]],
      ["2025-12-31", ["e"]],
    ]);
  });

  it("splits differently in another time zone", () => {
    const entries = [entry("a", "2026-12-02T05:00:00Z"), entry("b", "2026-12-02T04:59:00Z")];
    expect(groupByDay(entries, "UTC").map((group) => group.day)).toEqual(["2026-12-02"]);
    expect(groupByDay(entries, TORONTO).map((group) => group.day)).toEqual(["2026-12-02", "2026-12-01"]);
  });

  it("returns the original entry objects", () => {
    const first = entry("a", "2026-12-02T15:00:00Z");
    expect(groupByDay([first], TORONTO)[0].entries[0]).toBe(first);
  });
});
