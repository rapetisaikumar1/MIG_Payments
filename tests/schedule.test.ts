import { describe, expect, it } from "vitest";
import { generateSchedule, scheduleTotal, ScheduleError } from "@/lib/schedule";

describe("generateSchedule", () => {
  it("splits evenly and puts the remainder on the last instalment", () => {
    const rows = generateSchedule(10_000, 3, "2026-01-15");
    expect(rows.map((row) => row.amountCents)).toEqual([3333, 3333, 3334]);
    expect(rows.map((row) => row.dueDate)).toEqual(["2026-01-15", "2026-02-15", "2026-03-15"]);
    expect(scheduleTotal(rows)).toBe(10_000);
  });

  it("keeps a one-cent remainder on the final month", () => {
    const rows = generateSchedule(100, 3, "2026-01-31");
    expect(rows.map((row) => row.amountCents)).toEqual([33, 33, 34]);
    expect(rows.map((row) => row.dueDate)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
  });

  it("handles a single instalment and exact division", () => {
    expect(generateSchedule(150_000, 1, "2026-06-01")).toEqual([{ dueDate: "2026-06-01", amountCents: 150_000 }]);
    const even = generateSchedule(1_200_000, 8, "2026-06-01");
    expect(even.every((row) => row.amountCents === 150_000)).toBe(true);
    expect(scheduleTotal(even)).toBe(1_200_000);
  });

  it("rejects invalid totals, months, and dates", () => {
    expect(() => generateSchedule(0, 3, "2026-01-01")).toThrow(ScheduleError);
    expect(() => generateSchedule(100, 0, "2026-01-01")).toThrow(ScheduleError);
    expect(() => generateSchedule(100, 121, "2026-01-01")).toThrow(ScheduleError);
    expect(() => generateSchedule(100, 1.5, "2026-01-01")).toThrow(ScheduleError);
    expect(() => generateSchedule(100, 2, "2026-02-31")).toThrow(ScheduleError);
  });
});
