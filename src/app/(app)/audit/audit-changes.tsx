import type { Prisma } from "@prisma/client";
import { ChevronRight } from "lucide-react";
import { cn } from "cn";
import { auditChangeRows, isLongSummary, summarizeChanges, type AuditChangeRow } from "@/lib/audit-format";

const WRAP = "min-w-0 break-words [overflow-wrap:anywhere]";

/**
 * The "more" for one audit entry: the full message when the summary is long, and the
 * fields that changed (updates) or were recorded (creates/deletes). Native <details>, no JS.
 * Renders nothing when there's nothing beyond the summary to show.
 */
export function AuditChanges({
  summary,
  before,
  after,
  className,
}: {
  summary: string;
  before: Prisma.JsonValue | null;
  after: Prisma.JsonValue | null;
  className?: string;
}): React.JSX.Element | null {
  const long = isLongSummary(summary);
  const hasBefore = before !== null;
  const hasAfter = after !== null;
  const rows = auditChangeRows(before, after);
  const isValue = (hasBefore && !isPlainObject(before)) || (hasAfter && !isPlainObject(after));
  const isUpdate = !isValue && hasBefore && hasAfter;
  const changed = rows.filter((row) => row.changed);

  // A create/delete listing doesn't need to repeat text the full message already shows
  // (e.g. a sync result's `message`).
  const listed = isUpdate || isValue ? rows : rows.filter((row) => !(long && repeats(summary, row)));
  const showRows = listed.length > 0;
  if (!long && !showRows) return null;

  const label = long
    ? showRows
      ? "Details"
      : "Full message"
    : isValue
      ? "Details"
      : summarizeChanges(rows, hasBefore, hasAfter);

  return (
    <details className={cn("group/changes mt-1", className)}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-0.5 rounded-sm text-xs font-medium text-muted-foreground outline-none select-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/25 [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-3.5 transition-transform group-open/changes:rotate-90" />
        <span className="group-open/changes:hidden">{label}</span>
        <span className="hidden group-open/changes:inline">Hide</span>
      </summary>
      <div className="mt-2 max-w-3xl divide-y divide-border rounded-md border border-border bg-card text-xs leading-5">
        {long ? <p className={cn("px-3 py-2 whitespace-pre-line text-muted-foreground", WRAP)}>{summary}</p> : null}
        {!showRows ? null : isValue ? (
          <ValueList row={rows[0]} />
        ) : isUpdate ? (
          <ChangedList changed={changed} rows={rows} />
        ) : (
          <FieldList rows={listed} side={hasAfter ? "after" : "before"} />
        )}
      </div>
    </details>
  );
}

function isPlainObject(value: Prisma.JsonValue | null): boolean {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A long field value that the summary already contains word for word. */
function repeats(summary: string, row: AuditChangeRow): boolean {
  const value = row.after ?? row.before ?? "";
  return value.length >= 20 && summary.includes(value);
}

const ROW = "grid gap-x-4 gap-y-0.5 px-3 py-1.5 sm:grid-cols-[10rem_minmax(0,1fr)]";

/** Update: only the changed fields as `before → after`, then a count of the rest. */
function ChangedList({ changed, rows }: { changed: AuditChangeRow[]; rows: AuditChangeRow[] }) {
  const unchanged = rows.length - changed.length;
  if (!changed.length) {
    // Saved without a visible difference: list what was recorded so the toggle isn't empty.
    return <FieldList rows={rows} side="after" />;
  }
  return (
    <>
      <dl className="divide-y divide-border">
        {changed.map((row) => (
          <div key={row.key} className={ROW}>
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className={WRAP}>
              <span className="sr-only">Changed from </span>
              <span className="text-muted-foreground line-through decoration-muted-foreground/50">{row.before}</span>
              <span aria-hidden className="px-1.5 text-subtle-foreground">→</span>
              <span className="sr-only"> to </span>
              <span className="text-foreground">{row.after}</span>
            </dd>
          </div>
        ))}
      </dl>
      {unchanged > 0 ? (
        <p className="px-3 py-1.5 text-muted-foreground">
          {unchanged} unchanged {unchanged === 1 ? "field" : "fields"} hidden
        </p>
      ) : null}
    </>
  );
}

/** Create or delete: the recorded fields as a key/value list. */
function FieldList({ rows, side }: { rows: AuditChangeRow[]; side: "before" | "after" }) {
  return (
    <dl className="divide-y divide-border">
      {rows.map((row) => (
        <div key={row.key} className={ROW}>
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className={cn("text-foreground", WRAP)}>{row[side] ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Payloads that aren't objects (a list, a bare value): show each side as stored. */
function ValueList({ row }: { row: AuditChangeRow }) {
  return (
    <dl className="divide-y divide-border">
      {row.before !== undefined ? (
        <div className={ROW}>
          <dt className="text-muted-foreground">Before</dt>
          <dd className={cn(row.changed ? "text-muted-foreground" : "text-foreground", WRAP)}>{row.before}</dd>
        </div>
      ) : null}
      {row.after !== undefined ? (
        <div className={ROW}>
          <dt className="text-muted-foreground">After</dt>
          <dd className={cn("text-foreground", WRAP)}>{row.after}</dd>
        </div>
      ) : null}
    </dl>
  );
}
