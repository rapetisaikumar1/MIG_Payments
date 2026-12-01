import { describe, expect, it } from "vitest";
import type { ReportFilters } from "@/lib/queries";
import { filtersFromSearch, filtersToQuery } from "@/lib/report-filters";
import { REPORT_PERIODS, activePeriod, describeRange, periodHref, periodRange } from "@/lib/report-periods";

const roundTrip = (filters: ReportFilters) => filtersFromSearch(new URLSearchParams(filtersToQuery(filters)));
const hrefFilters = (href: string) => filtersFromSearch(new URLSearchParams(href.split("?")[1]));

describe("report periods", () => {
  it("lists the four presets in order", () => {
    expect(REPORT_PERIODS.map((period) => period.label)).toEqual(["This month", "Last month", "This year", "All dates"]);
  });

  it("computes preset ranges relative to a month", () => {
    expect(periodRange("this-month", "2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(periodRange("last-month", "2026-12")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(periodRange("last-month", "2026-01")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(periodRange("last-month", "2028-03")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(periodRange("this-year", "2026-12")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    const all = periodRange("all", "2026-12");
    expect(all).toEqual({ from: undefined, to: undefined });
    expect("from" in all && "to" in all).toBe(true);
  });

  it("defaults to the current month", () => {
    expect(periodRange("this-month").from).toMatch(/^\d{4}-\d{2}-01$/);
  });

  it("finds the active preset or reports custom", () => {
    expect(activePeriod({ from: "2026-12-01", to: "2026-12-31" }, "2026-12")).toBe("this-month");
    expect(activePeriod({ from: "2026-11-01", to: "2026-11-30" }, "2026-12")).toBe("last-month");
    expect(activePeriod({ from: "2026-01-01", to: "2026-12-31" }, "2026-12")).toBe("this-year");
    expect(activePeriod({}, "2026-12")).toBe("all");
    expect(activePeriod({ from: "", to: "" }, "2026-12")).toBe("all");
    expect(activePeriod({ from: "2026-12-01" }, "2026-12")).toBe("custom");
    expect(activePeriod({ from: "2026-12-02", to: "2026-12-31" }, "2026-12")).toBe("custom");
    expect(activePeriod({ from: "2025-12-01", to: "2025-12-31" }, "2026-12")).toBe("custom");
  });

  it("describes ranges", () => {
    expect(describeRange({ from: "2026-12-01", to: "2026-12-31" })).toBe("December 2026");
    expect(describeRange({ from: "2028-02-01", to: "2028-02-29" })).toBe("February 2028");
    expect(describeRange({ from: "2026-01-01", to: "2026-12-31" })).toBe("2026");
    expect(describeRange({ from: "2026-12-03", to: "2027-01-09" })).toBe("Dec 3, 2026 – Jan 9, 2027");
    expect(describeRange({ from: "2026-12-01", to: "2026-12-30" })).toBe("Dec 1, 2026 – Dec 30, 2026");
    expect(describeRange({ from: "2026-12-05", to: "2026-12-05" })).toBe("Dec 5, 2026");
    expect(describeRange({ from: "2026-12-01" })).toBe("From Dec 1, 2026");
    expect(describeRange({ to: "2026-12-31" })).toBe("Until Dec 31, 2026");
    expect(describeRange({})).toBe("All dates");
    expect(describeRange({ from: "", to: "" })).toBe("All dates");
  });

  it("builds period links that keep the other filters", () => {
    const filters: ReportFilters = { view: "all", basis: "due", from: "2026-12-01", to: "2026-12-31", status: "PAID", currency: "CAD", q: "amelia" };
    const href = periodHref(filters, "last-month", "2026-12");
    expect(href.startsWith("/reports?")).toBe(true);
    expect(hrefFilters(href)).toEqual({ ...filters, from: "2026-11-01", to: "2026-11-30" });
  });

  it("keeps all dates on the received view (does not fall back to this month)", () => {
    const filters: ReportFilters = { view: "received", basis: "received", from: "2026-12-01", to: "2026-12-31", status: "", currency: "", q: "" };
    const href = periodHref(filters, "all", "2026-12");
    expect(href).toContain("from=&to=");
    const parsed = hrefFilters(href);
    expect(parsed.from).toBeUndefined();
    expect(parsed.to).toBeUndefined();
    expect(activePeriod(parsed, "2026-12")).toBe("all");
  });
});

describe("report filters round trip", () => {
  const views: ReportFilters["view"][] = ["received", "missed", "all", "closed"];
  const ranges = [{}, { from: "2026-12-01" }, { to: "2026-12-31" }, { from: "2026-11-01", to: "2026-11-30" }];

  it("preserves filters for every view and range", () => {
    for (const view of views) {
      for (const basis of ["received", "due"] as const) {
        for (const range of ranges) {
          const filters: ReportFilters = { view, basis, from: undefined, to: undefined, ...range, status: "MISSED", currency: "USD", q: "x" };
          expect(roundTrip(filters)).toEqual(filters);
        }
      }
    }
  });

  it("still defaults a bare received link to this month", () => {
    const parsed = filtersFromSearch(new URLSearchParams("view=received"));
    expect(parsed.from).toMatch(/-01$/);
    expect(parsed.to).toBeDefined();
  });
});
