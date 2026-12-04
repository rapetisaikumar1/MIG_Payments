import { formatDisplayDate, formatTimestamp, isDateOnly } from "@/lib/dates";

/**
 * Pure helpers that turn the before/after JSON stored on audit rows into short,
 * human-readable rows for the audit log. No React here.
 */

const ACRONYMS: Record<string, string> = { id: "ID", ids: "IDs", url: "URL", urls: "URLs", api: "API", csv: "CSV" };

/** "amountReceivedCents" -> "Amount received", "roleId" -> "Role", "isActive" -> "Active", "driveUrls" -> "Drive URLs". */
// Stored field names whose on-screen name changed ("Payment methods" are now "Accounts").
const FIELD_LABELS: Record<string, string> = { method: "Account" };

export function humanizeField(key: string): string {
  if (FIELD_LABELS[key]) return FIELD_LABELS[key];
  let words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
  if (words.length > 1 && words[0] === "is") words = words.slice(1);
  if (words.length > 1 && (words.at(-1) === "cents" || words.at(-1) === "id")) words = words.slice(0, -1);
  if (!words.length) return key;
  const text = words.map((word) => ACRONYMS[word] ?? word).join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Keys that may carry credentials. Flags *about* a password are fine to show.
const SECRET_KEY = /pass(word|wd|phrase)|hash|token|secret|salt|api[-_]?key|private[-_]?key|credential/i;
const SAFE_PASSWORD_FLAG = /^(must[-_]?change[-_]?password|password[-_]?(changed|updated|reset|set)[-_]?at)$/i;

function isSecretKey(key: string): boolean {
  return SECRET_KEY.test(key) && !SAFE_PASSWORD_FLAG.test(key);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

const centsFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Compact JSON with secret-looking keys removed at any depth. */
function compactJson(value: unknown): string {
  return JSON.stringify(value, (key, inner: unknown) => (key && isSecretKey(key) ? undefined : inner)) ?? "—";
}

/** One stored value as display text. Money keys (`…Cents`) are shown in units; the currency is not known here. */
export function formatAuditValue(key: string, value: unknown): string {
  if (value === undefined || value === null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") {
    if (/cents$/i.test(key) && Number.isFinite(value)) return centsFormat.format(value / 100);
    return String(value);
  }
  if (typeof value === "string") {
    if (isDateOnly(value)) return formatDisplayDate(value);
    if (ISO_TIMESTAMP.test(value)) {
      const date = new Date(value);
      if (!Number.isNaN(date.getTime())) return formatTimestamp(date);
    }
    return value;
  }
  if (Array.isArray(value)) {
    if (!value.length) return "None";
    if (value.every((item) => typeof item === "string")) return value.join(", ");
    return compactJson(value);
  }
  return compactJson(value);
}

export type AuditChangeRow = { key: string; label: string; before?: string; after?: string; changed: boolean };

/** Missing, null and "" all read as "—", so they count as the same value. */
function normalize(value: unknown): unknown {
  return value === undefined || value === "" ? null : value;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => deepEqual(item, b[index]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) if (!deepEqual(a[key], b[key])) return false;
    return true;
  }
  return false;
}

/**
 * Rows for an audit entry's before/after. Objects are compared key by key (before's keys
 * first, then any only in after); anything else becomes a single "value" row. Secret-looking
 * keys never produce a row.
 */
export function auditChangeRows(before: unknown, after: unknown): AuditChangeRow[] {
  const hasBefore = before !== undefined && before !== null;
  const hasAfter = after !== undefined && after !== null;
  if (!hasBefore && !hasAfter) return [];

  const objects = (!hasBefore || isPlainObject(before)) && (!hasAfter || isPlainObject(after));
  if (!objects) {
    return [
      {
        key: "value",
        label: "Value",
        before: hasBefore ? formatAuditValue("value", before) : undefined,
        after: hasAfter ? formatAuditValue("value", after) : undefined,
        changed: hasBefore && hasAfter && !deepEqual(before, after),
      },
    ];
  }

  const prev = hasBefore ? (before as Record<string, unknown>) : {};
  const next = hasAfter ? (after as Record<string, unknown>) : {};
  const keys = Array.from(new Set([...Object.keys(prev), ...Object.keys(next)]));
  return keys
    .filter((key) => !isSecretKey(key))
    .map((key) => ({
      key,
      label: humanizeField(key),
      before: hasBefore ? formatAuditValue(key, prev[key]) : undefined,
      after: hasAfter ? formatAuditValue(key, next[key]) : undefined,
      changed: hasBefore && hasAfter && !deepEqual(normalize(prev[key]), normalize(next[key])),
    }));
}

function fields(count: number): string {
  return `${count} ${count === 1 ? "field" : "fields"}`;
}

/** Toggle label: "2 fields changed" for updates, "5 fields" for a create or delete. */
export function summarizeChanges(rows: AuditChangeRow[], hasBefore: boolean, hasAfter: boolean): string {
  if (hasBefore && hasAfter) {
    const changed = rows.filter((row) => row.changed).length;
    return changed ? `${fields(changed)} changed` : "No fields changed";
  }
  return fields(rows.length);
}

export const LONG_SUMMARY = 140;

/** Summaries this long (or carrying a URL) are clipped in the list and shown in full on demand. */
export function isLongSummary(summary: string): boolean {
  return summary.length > LONG_SUMMARY || /https?:\/\/|www\./i.test(summary);
}
