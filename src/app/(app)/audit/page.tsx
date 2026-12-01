import type { Prisma } from "@prisma/client";
import Form from "next/form";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { AuditActionBadge, humanizeAuditAction, humanizeEntityType } from "@/components/audit-action-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell, SearchInput, ToolbarGroup, ToolbarRangeSeparator, toolbarClasses } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { appTimeZone, formatTimestamp, isDateOnly } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { requirePagePermission } from "@/lib/session";
import { firstParams, type SearchParamValue } from "@/lib/search-params";
import { cn } from "cn";
import { AUDIT_PAGE_SIZE, auditPageCount, auditPageRedirect, parseAuditPage } from "./pagination";

export const metadata = { title: "Audit log" };

const SYSTEM_ACTOR = "system";

const AUDIT_PARAMS = ["q", "actor", "action", "entity", "from", "to", "page"] as const;
type AuditSearch = Partial<Record<(typeof AUDIT_PARAMS)[number], SearchParamValue>>;

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<AuditSearch>;
}) {
  await requirePagePermission("audit:view");
  const params = firstParams(await searchParams, AUDIT_PARAMS);
  const term = params.q?.trim();
  const from = params.from && isDateOnly(params.from) ? params.from : "";
  const to = params.to && isDateOnly(params.to) ? params.to : "";
  const filters: Prisma.AuditLogWhereInput[] = [];
  if (term) {
    filters.push({
      OR: [
        { summary: { contains: term, mode: "insensitive" } },
        { actorName: { contains: term, mode: "insensitive" } },
        { actorEmail: { contains: term, mode: "insensitive" } },
        { entityType: { contains: term, mode: "insensitive" } },
      ],
    });
  }
  if (params.actor) filters.push({ actorEmail: params.actor === SYSTEM_ACTOR ? null : params.actor });
  if (params.action) filters.push({ action: params.action });
  if (params.entity) filters.push({ entityType: params.entity });
  if (from) filters.push({ createdAt: { gte: startOfDay(from) } });
  if (to) filters.push({ createdAt: { lt: startOfDay(to, 1) } });
  const where: Prisma.AuditLogWhereInput | undefined = filters.length ? { AND: filters } : undefined;
  const page = parseAuditPage(params.page);

  const [entries, total, actors, actions, entities] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      // Newest first; id breaks ties so pages don't overlap when timestamps collide.
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * AUDIT_PAGE_SIZE,
      take: AUDIT_PAGE_SIZE,
    }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      distinct: ["actorEmail"],
      select: { actorEmail: true, actorName: true },
      orderBy: { actorEmail: "asc" },
    }),
    prisma.auditLog.findMany({ distinct: ["action"], select: { action: true }, orderBy: { action: "asc" } }),
    prisma.auditLog.findMany({ distinct: ["entityType"], select: { entityType: true }, orderBy: { entityType: "asc" } }),
  ]);
  const filtered = Boolean(term || params.actor || params.action || params.entity || from || to);
  const pageCount = auditPageCount(total);
  const firstShown = entries.length ? (page - 1) * AUDIT_PAGE_SIZE + 1 : 0;
  const lastShown = (page - 1) * AUDIT_PAGE_SIZE + entries.length;
  const pageHref = (target: number) => {
    const query = new URLSearchParams();
    for (const key of ["q", "actor", "action", "entity", "from", "to"] as const) {
      const value = params[key];
      if (value) query.set(key, value);
    }
    if (target > 1) query.set("page", String(target));
    const text = query.toString();
    return text ? `/audit?${text}` : "/audit";
  };
  // A page number past the end (stale link, hand-edited URL, entries filtered away):
  // go to the last page instead of an empty list whose Previous link is also empty.
  const lastPage = auditPageRedirect(page, total);
  if (lastPage !== null) redirect(pageHref(lastPage));

  return (
    <div>
      <PageHeader title="Audit log" />
      <DataTableShell
        toolbar={
          <Form className={toolbarClasses} action="/audit">
            <SearchInput
              id="audit-q"
              name="q"
              defaultValue={params.q ?? ""}
              placeholder="Summary, person, or record"
              aria-label="Search"
            />
            <NativeSelect id="audit-actor" name="actor" defaultValue={params.actor ?? ""} aria-label="Person" className="sm:max-w-44" selectClassName="w-full">
              <option value="">Anyone</option>
              {actors.map((actor) => (
                <option key={actor.actorEmail ?? SYSTEM_ACTOR} value={actor.actorEmail ?? SYSTEM_ACTOR}>
                  {actor.actorEmail ? actor.actorName || actor.actorEmail : "System"}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect id="audit-action" name="action" defaultValue={params.action ?? ""} aria-label="Action" selectClassName="w-full">
              <option value="">Any action</option>
              {actions.map(({ action }) => (
                <option key={action} value={action}>
                  {humanizeAuditAction(action)}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect id="audit-entity" name="entity" defaultValue={params.entity ?? ""} aria-label="Record type" selectClassName="w-full">
              <option value="">Any record</option>
              {entities.map(({ entityType }) => (
                <option key={entityType} value={entityType}>
                  {humanizeEntityType(entityType)}
                </option>
              ))}
            </NativeSelect>
            <ToolbarGroup full>
              <Input id="audit-from" type="date" name="from" defaultValue={from} aria-label="From" className="tabular sm:w-[8.5rem]" />
              <ToolbarRangeSeparator />
              <Input id="audit-to" type="date" name="to" defaultValue={to} aria-label="To" className="tabular sm:w-[8.5rem]" />
            </ToolbarGroup>
            <ToolbarGroup>
              <Button type="submit" variant="outline">
                Filter
              </Button>
              {filtered ? (
                <a href="/audit" className={buttonVariants({ variant: "ghost" })}>
                  Clear
                </a>
              ) : null}
            </ToolbarGroup>
          </Form>
        }
        footer={
          total ? (
            <>
              <span className="tabular">
                {firstShown ? `${firstShown}–${lastShown} of ${total}` : `${total}`} {total === 1 ? "entry" : "entries"}
                {filtered ? " matching these filters" : ""}
              </span>
              {pageCount > 1 ? (
                <nav aria-label="Audit log pages" className="flex items-center gap-2">
                  <span className="tabular">
                    Page {page} of {pageCount}
                  </span>
                  {page > 1 ? (
                    <Link href={pageHref(page - 1)} className={buttonVariants({ variant: "outline", size: "sm" })}>
                      Previous
                    </Link>
                  ) : (
                    <span aria-disabled className={buttonVariants({ variant: "outline", size: "sm" })}>
                      Previous
                    </span>
                  )}
                  {page < pageCount ? (
                    <Link href={pageHref(page + 1)} className={buttonVariants({ variant: "outline", size: "sm" })}>
                      Next
                    </Link>
                  ) : (
                    <span aria-disabled className={buttonVariants({ variant: "outline", size: "sm" })}>
                      Next
                    </span>
                  )}
                </nav>
              ) : null}
            </>
          ) : undefined
        }
      >
        {entries.length === 0 ? (
          <EmptyState
            bare
            title="No matching activity yet."
            description={filtered ? "Try a wider date range or clear the filters." : "Changes to payments, plans, and accounts will be listed here."}
          />
        ) : (
          <>
            <ul className="divide-y divide-border md:hidden">
              {entries.map((entry) => {
                const quiet = isSession(entry.action);
                return (
                  <li key={entry.id} className={cn("px-4 py-3", quiet && "text-muted-foreground")}>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <AuditActionBadge action={entry.action} />
                      <span className="text-xs text-muted-foreground">{humanizeEntityType(entry.entityType)}</span>
                      <span className="ml-auto text-xs text-muted-foreground tabular">{formatTimestamp(entry.createdAt)}</span>
                    </div>
                    <p className="mt-1.5 text-[13px] break-words">{entry.summary}</p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground" title={`${entry.actorName || "System"} · ${entry.actorEmail || "no email"}`}>
                      {entry.actorName || "System"} · {entry.actorEmail || "no email"}
                    </p>
                    <ChangeDetails before={entry.before} after={entry.after} />
                  </li>
                );
              })}
            </ul>
            <Table className="min-w-[860px] max-md:hidden">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-44">Time</TableHead>
                  <TableHead className="w-52">Person</TableHead>
                  <TableHead className="w-28">Action</TableHead>
                  <TableHead className="w-32">Record</TableHead>
                  <TableHead>Summary</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((entry) => {
                  const quiet = isSession(entry.action);
                  return (
                    <TableRow key={entry.id} className={cn("[&>td]:align-top", quiet && "[&_td]:text-muted-foreground")}>
                      <TableCell className="text-muted-foreground tabular">{formatTimestamp(entry.createdAt)}</TableCell>
                      <TableCell className="max-w-60">
                        <p className={cn("truncate", !quiet && "font-medium")} title={entry.actorName || "System"}>{entry.actorName || "System"}</p>
                        <p className="truncate text-xs text-muted-foreground" title={entry.actorEmail || "no email"}>{entry.actorEmail || "no email"}</p>
                      </TableCell>
                      <TableCell>
                        <AuditActionBadge action={entry.action} />
                      </TableCell>
                      <TableCell>{humanizeEntityType(entry.entityType)}</TableCell>
                      <TableCell className="min-w-80 whitespace-normal">
                        <p className="break-words">{entry.summary}</p>
                        <ChangeDetails before={entry.before} after={entry.after} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </>
        )}
      </DataTableShell>
    </div>
  );
}

/** Sign-in/out entries are routine; they render quieter than changes to records. */
function isSession(action: string) {
  return action === "LOGIN" || action === "LOGOUT";
}

/** Midnight (plus `addDays`) of a YYYY-MM-DD date in the app time zone, as a UTC instant. */
function startOfDay(iso: string, addDays = 0): Date {
  const [year, month, day] = iso.split("-").map(Number);
  const guess = new Date(Date.UTC(year, month - 1, day + addDays));
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: appTimeZone(),
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(guess)
      .map((part) => [part.type, part.value]),
  );
  const asZoned = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return new Date(guess.getTime() - (asZoned - guess.getTime()));
}




function isRecord(value: Prisma.JsonValue | null): value is Prisma.JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function show(value: Prisma.JsonValue | undefined) {
  if (value === undefined) return "—";
  if (value === null) return "empty";
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** Expandable before/after for entries that stored them. Native <details>, no JS. */
function ChangeDetails({ before, after }: { before: Prisma.JsonValue | null; after: Prisma.JsonValue | null }) {
  if (before === null && after === null) return null;
  const objects = (before === null || isRecord(before)) && (after === null || isRecord(after));
  const keys = objects
    ? Array.from(new Set([...Object.keys((before as Prisma.JsonObject | null) ?? {}), ...Object.keys((after as Prisma.JsonObject | null) ?? {})]))
    : [];
  return (
    <details className="group mt-1">
      <summary className="inline-flex cursor-pointer list-none items-center gap-0.5 rounded-sm text-xs font-medium text-muted-foreground outline-none select-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/25 [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-3.5 transition-transform group-open:rotate-90" />
        <span className="group-open:hidden">Show changes</span>
        <span className="hidden group-open:inline">Hide changes</span>
      </summary>
      {objects && keys.length ? (
        <div className="mt-2 max-w-3xl overflow-x-auto rounded-md border border-border bg-card">
          <table className="w-full text-xs">
            <thead className="bg-muted text-left text-muted-foreground">
              <tr>
                <th className="px-2.5 py-1.5 font-medium">Field</th>
                {before !== null ? <th className="px-2.5 py-1.5 font-medium">Before</th> : null}
                {after !== null ? <th className="px-2.5 py-1.5 font-medium">After</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {keys.map((key) => {
                const prev = isRecord(before) ? before[key] : undefined;
                const next = isRecord(after) ? after[key] : undefined;
                const changed = before !== null && after !== null && JSON.stringify(prev) !== JSON.stringify(next);
                return (
                  <tr key={key} className="align-top">
                    <td className="px-2.5 py-1.5 font-medium whitespace-nowrap text-muted-foreground">{key}</td>
                    {before !== null ? (
                      <td className={cn("px-2.5 py-1.5 break-all text-foreground", changed && "text-danger line-through decoration-danger/40")}>{show(prev)}</td>
                    ) : null}
                    {after !== null ? (
                      <td className={cn("px-2.5 py-1.5 break-all text-foreground", changed && "font-medium text-success")}>{show(next)}</td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-2 grid max-w-3xl gap-2 sm:grid-cols-2">
          {before !== null ? <JsonBlock label="Before" value={before} /> : null}
          {after !== null ? <JsonBlock label="After" value={after} /> : null}
        </div>
      )}
    </details>
  );
}

function JsonBlock({ label, value }: { label: string; value: Prisma.JsonValue }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-xs text-muted-foreground">{label}</p>
      <pre className="max-h-64 overflow-auto rounded-md border border-border bg-muted p-2.5 font-mono text-[11px] leading-4 whitespace-pre-wrap break-all">
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}
