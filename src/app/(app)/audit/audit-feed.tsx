import type { AuditLog } from "@prisma/client";
import { AuditActionBadge, humanizeEntityType } from "@/components/audit-action-badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { initialsFor } from "@/components/users/format";
import { formatAuditDay, formatAuditTime, groupByDay } from "@/lib/audit-days";
import { isLongSummary } from "@/lib/audit-format";
import { appTimeZone, formatTimestamp, todayISO } from "@/lib/dates";
import { cn } from "cn";
import { AuditChanges } from "./audit-changes";

export type AuditEntry = Pick<
  AuditLog,
  "id" | "createdAt" | "actorName" | "actorEmail" | "action" | "entityType" | "entityId" | "summary" | "before" | "after"
>;

/** Sign-in/out entries are routine; they render quieter than changes to records. */
function isSession(action: string) {
  return action === "LOGIN" || action === "LOGOUT";
}

/**
 * The audit log as a day-grouped activity feed. Renders inside the page's bordered
 * `DataTableShell` (which supplies the toolbar, border and footer), so it has no outer box.
 *
 * Each entry is one grid row whose cells move with CSS grid areas, so nothing is rendered twice:
 *   md+     time | person | badge · record / summary / changes
 *   phones  badge · record ……… time / summary / person / changes
 */
export function AuditFeed({ entries }: { entries: AuditEntry[] }) {
  const timeZone = appTimeZone();
  const today = todayISO(timeZone);
  const days = groupByDay(entries, timeZone);

  return (
    <div>
      {days.map((group, index) => {
        const headingId = `audit-day-${group.day}`;
        return (
          <section key={group.day} aria-labelledby={headingId}>
            <div
              className={cn(
                "flex h-8 items-center justify-between gap-3 border-b border-border bg-muted px-4 text-xs font-medium text-muted-foreground",
                index > 0 && "border-t",
              )}
            >
              <h2 id={headingId}>{formatAuditDay(group.day, today)}</h2>
              <span className="tabular">
                {group.entries.length}
                <span className="sr-only"> {group.entries.length === 1 ? "entry" : "entries"}</span>
              </span>
            </div>
            <ul className="divide-y divide-border">
              {group.entries.map((entry) => (
                <AuditRow key={entry.id} entry={entry} timeZone={timeZone} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function AuditRow({ entry, timeZone }: { entry: AuditEntry; timeZone: string }) {
  const quiet = isSession(entry.action);
  const name = entry.actorName?.trim() || entry.actorEmail || "System";
  return (
    <li
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-4 py-2.5 [grid-template-areas:'head_time'_'summary_summary'_'person_person'_'changes_changes']",
        "md:grid-cols-[4rem_12rem_minmax(0,1fr)] md:gap-x-4 md:[grid-template-areas:'time_person_head'_'time_person_summary'_'time_person_changes']",
      )}
    >
      <time
        dateTime={entry.createdAt.toISOString()}
        title={formatTimestamp(entry.createdAt, timeZone)}
        className="self-start text-xs leading-6 whitespace-nowrap text-muted-foreground tabular [grid-area:time] max-md:text-right"
      >
        {formatAuditTime(entry.createdAt, timeZone)}
      </time>

      <div
        className="mt-1 flex min-w-0 items-center gap-2 self-start [grid-area:person] md:mt-0 md:h-6"
        title={entry.actorEmail ?? undefined}
      >
        <Avatar size="sm" className="max-md:hidden">
          <AvatarFallback>{initialsFor(name)}</AvatarFallback>
        </Avatar>
        <span
          className={cn(
            "truncate text-xs text-muted-foreground md:text-[13px]",
            !quiet && "md:font-medium md:text-foreground",
          )}
        >
          {name}
        </span>
      </div>

      <div className="flex min-h-6 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 [grid-area:head]">
        <AuditActionBadge action={entry.action} />
        <span className="text-xs text-muted-foreground">{humanizeEntityType(entry.entityType)}</span>
      </div>

      <p
        className={cn(
          "mt-0.5 min-w-0 text-[13px] leading-5 break-words [grid-area:summary]",
          isLongSummary(entry.summary) && "line-clamp-2",
          quiet && "text-muted-foreground",
        )}
      >
        {entry.summary}
      </p>

      <div className="min-w-0 [grid-area:changes]">
        <AuditChanges summary={entry.summary} before={entry.before} after={entry.after} className="mt-1" />
      </div>
    </li>
  );
}
