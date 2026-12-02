import { appTimeZone, parseDateOnly, todayISO } from "@/lib/dates";

/** "YYYY-MM-DD" of the instant's calendar day in the app time zone. */
export function auditDayKey(date: Date, timeZone: string = appTimeZone()): string {
  return todayISO(timeZone, date);
}

/** The day before a "YYYY-MM-DD" key. */
function previousDayKey(dayKey: string): string {
  const date = parseDateOnly(dayKey);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Heading for a day of audit entries: "Today", "Yesterday", "Mon, Dec 1" (same year as today)
 * or "Mon, Dec 1, 2025" (any other year). Both keys are "YYYY-MM-DD" in the app time zone.
 */
export function formatAuditDay(dayKey: string, todayKey: string): string {
  if (dayKey === todayKey) return "Today";
  if (dayKey === previousDayKey(todayKey)) return "Yesterday";
  const sameYear = dayKey.slice(0, 4) === todayKey.slice(0, 4);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(parseDateOnly(dayKey));
}

/** Clock time of the instant in the app time zone, e.g. "4:18 PM". */
export function formatAuditTime(date: Date, timeZone: string = appTimeZone()): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  })
    .format(date)
    .replace(/ /g, " ");
}

/**
 * Groups entries by their app-time-zone day, keeping the input order both across and within days
 * (the audit log passes entries newest first, so days come out newest first).
 */
export function groupByDay<T extends { createdAt: Date }>(
  entries: T[],
  timeZone: string = appTimeZone(),
): { day: string; entries: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const day = auditDayKey(entry.createdAt, timeZone);
    const group = groups.get(day);
    if (group) group.push(entry);
    else groups.set(day, [entry]);
  }
  return Array.from(groups, ([day, dayEntries]) => ({ day, entries: dayEntries }));
}
