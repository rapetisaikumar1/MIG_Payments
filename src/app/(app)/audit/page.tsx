import type { Prisma } from "@prisma/client";
import Form from "next/form";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { humanizeAuditAction, humanizeEntityType } from "@/components/audit-action-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { DataTableShell, SearchInput, ToolbarGroup, ToolbarRangeSeparator, toolbarClasses } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { SegmentedLinks } from "@/components/link-tabs";
import { PageHeader } from "@/components/page-header";
import { appTimeZone, isDateOnly } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { searchTerm } from "@/lib/queries";
import { loadEarly, requirePagePermission } from "@/lib/session";
import { firstParams, type SearchParamValue } from "@/lib/search-params";
import { cn } from "cn";
import { AuditFeed } from "./audit-feed";
import { AUDIT_PAGE_SIZE, auditPageCount, auditPageRedirect, parseAuditPage } from "./pagination";

export const metadata = { title: "Audit log" };

const SYSTEM_ACTOR = "system";
const SESSION_ACTIONS = ["LOGIN", "LOGOUT"];

const KINDS = [
  { id: "all", label: "All activity" },
  { id: "changes", label: "Changes" },
  { id: "sessions", label: "Sign-ins" },
] as const;
type Kind = (typeof KINDS)[number]["id"];

const AUDIT_PARAMS = ["kind", "q", "actor", "action", "entity", "from", "to", "page"] as const;
const FILTER_KEYS = ["kind", "q", "actor", "action", "entity", "from", "to"] as const;
type AuditSearch = Partial<Record<(typeof AUDIT_PARAMS)[number], SearchParamValue>>;

type FilterOptionRow = { kind: "action" | "actor" | "entity"; value: string | null; actorName: string | null };

/**
 * The Person, Action and Record type choices: every distinct value in the log, sorted by the
 * database (ascending, no value last), with each person's name. One query (GROUP BY, not
 * Prisma's in-memory distinct) instead of three, so the page needs fewer connections at once.
 */
async function loadFilterOptions() {
  const rows = await prisma.$queryRaw<FilterOptionRow[]>`
    SELECT 'actor' AS "kind", "actorEmail" AS "value", MAX("actorName") AS "actorName"
    FROM "AuditLog" GROUP BY "actorEmail"
    UNION ALL
    SELECT 'action', "action", NULL FROM "AuditLog" GROUP BY "action"
    UNION ALL
    SELECT 'entity', "entityType", NULL FROM "AuditLog" GROUP BY "entityType"
    ORDER BY "kind", "value" ASC`;
  const values = (kind: FilterOptionRow["kind"]) => rows.filter((row) => row.kind === kind);
  return {
    actors: values("actor").map((row) => ({ actorEmail: row.value, actorName: row.actorName })),
    actions: values("action").map((row) => ({ action: row.value ?? "" })),
    entities: values("entity").map((row) => ({ entityType: row.value ?? "" })),
  };
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<AuditSearch>;
}) {
  const params = firstParams(await searchParams, AUDIT_PARAMS);
  const kind: Kind = params.kind === "changes" || params.kind === "sessions" ? params.kind : "all";
  const term = params.q?.trim();
  const from = params.from && isDateOnly(params.from) ? params.from : "";
  const to = params.to && isDateOnly(params.to) ? params.to : "";
  const filters: Prisma.AuditLogWhereInput[] = [];
  if (kind === "changes") filters.push({ action: { notIn: SESSION_ACTIONS } });
  if (kind === "sessions") filters.push({ action: { in: SESSION_ACTIONS } });
  if (term) {
    const like = searchTerm(term);
    filters.push({
      OR: [
        { summary: { contains: like, mode: "insensitive" } },
        { actorName: { contains: like, mode: "insensitive" } },
        { actorEmail: { contains: like, mode: "insensitive" } },
        { entityType: { contains: like, mode: "insensitive" } },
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

  // Loaded alongside the session check; used only once the check has passed.
  const pageLoad = loadEarly(Promise.all([
    prisma.auditLog.findMany({
      where,
      // Newest first; id breaks ties so pages don't overlap when timestamps collide.
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * AUDIT_PAGE_SIZE,
      take: AUDIT_PAGE_SIZE,
      select: {
        id: true,
        createdAt: true,
        actorName: true,
        actorEmail: true,
        action: true,
        entityType: true,
        entityId: true,
        summary: true,
        before: true,
        after: true,
      },
    }),
    prisma.auditLog.count({ where }),
    loadFilterOptions(),
  ]));
  await requirePagePermission("audit:view");
  const [entries, total, { actors, actions, entities }] = await pageLoad;
  // The kind switch is a view, not a filter: "Clear" keeps it.
  const filtered = Boolean(term || params.actor || params.action || params.entity || from || to);
  const pageCount = auditPageCount(total);
  const firstShown = entries.length ? (page - 1) * AUDIT_PAGE_SIZE + 1 : 0;
  const lastShown = (page - 1) * AUDIT_PAGE_SIZE + entries.length;

  const href = (overrides: Partial<Record<(typeof FILTER_KEYS)[number], string>>, target = 1) => {
    const query = new URLSearchParams();
    for (const key of FILTER_KEYS) {
      const value = key in overrides ? overrides[key] : params[key];
      if (value && !(key === "kind" && value === "all")) query.set(key, value);
    }
    if (target > 1) query.set("page", String(target));
    const text = query.toString();
    return text ? `/audit?${text}` : "/audit";
  };
  const pageHref = (target: number) => href({}, target);
  // A page number past the end (stale link, hand-edited URL, entries filtered away):
  // go to the last page instead of an empty list whose Previous link is also empty.
  const lastPage = auditPageRedirect(page, total);
  if (lastPage !== null) redirect(pageHref(lastPage));

  const actionOptions = actions
    .map(({ action }) => action)
    .filter((action) => (kind === "changes" ? !SESSION_ACTIONS.includes(action) : true));
  const clearHref = kind === "all" ? "/audit" : `/audit?kind=${kind}`;

  return (
    <div>
      <PageHeader title="Audit log" description="Who changed what, and when. Newest first." />
      <DataTableShell
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedLinks
              label="Activity type"
              active={kind}
              items={KINDS.map((item) => ({
                id: item.id,
                label: item.label,
                // Sign-ins hide the action and record filters, so don't carry them over.
                href: href(item.id === "sessions" ? { kind: item.id, action: "", entity: "" } : { kind: item.id }),
              }))}
              className="max-sm:w-full"
            />
            {/* Keyed by the applied filters: the fields are uncontrolled, so without a remount a
                client-side "Clear" would leave old selections in place and Filter would re-apply them. */}
            <Form key={href({})} action="/audit" className={cn(toolbarClasses, "max-sm:w-full")}>
              {kind !== "all" ? <input type="hidden" name="kind" value={kind} /> : null}
              <SearchInput
                id="audit-q"
                name="q"
                defaultValue={params.q ?? ""}
                placeholder="Search activity"
                aria-label="Search activity"
              />
              <NativeSelect id="audit-actor" name="actor" defaultValue={params.actor ?? ""} aria-label="Person" className="sm:max-w-44" selectClassName="w-full">
                <option value="">Anyone</option>
                {actors.map((actor) => (
                  <option key={actor.actorEmail ?? SYSTEM_ACTOR} value={actor.actorEmail ?? SYSTEM_ACTOR}>
                    {actor.actorEmail ? actor.actorName || actor.actorEmail : "System"}
                  </option>
                ))}
              </NativeSelect>
              {kind === "sessions" ? null : (
                <NativeSelect id="audit-action" name="action" defaultValue={params.action ?? ""} aria-label="Action" selectClassName="w-full">
                  <option value="">Any action</option>
                  {actionOptions.map((action) => (
                    <option key={action} value={action}>
                      {humanizeAuditAction(action)}
                    </option>
                  ))}
                </NativeSelect>
              )}
              {kind === "sessions" ? null : (
                <NativeSelect id="audit-entity" name="entity" defaultValue={params.entity ?? ""} aria-label="Record type" selectClassName="w-full">
                  <option value="">Any record</option>
                  {entities.map(({ entityType }) => (
                    <option key={entityType} value={entityType}>
                      {humanizeEntityType(entityType)}
                    </option>
                  ))}
                </NativeSelect>
              )}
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
                  <Link href={clearHref} className={buttonVariants({ variant: "ghost" })}>
                    Clear
                  </Link>
                ) : null}
              </ToolbarGroup>
            </Form>
          </div>
        }
        footer={
          total ? (
            <>
              <span className="tabular">
                {firstShown ? `${firstShown}–${lastShown} of ${total}` : `${total}`} {total === 1 ? "entry" : "entries"}
                {filtered ? " matching these filters" : ""}
              </span>
              {pageCount > 1 ? (
                <nav aria-label="Audit log pages" className="flex items-center gap-1.5">
                  <span className="mr-1 tabular">
                    Page {page} of {pageCount}
                  </span>
                  <PageLink href={page > 1 ? pageHref(page - 1) : null} label="Previous page">
                    <ChevronLeft aria-hidden />
                  </PageLink>
                  <PageLink href={page < pageCount ? pageHref(page + 1) : null} label="Next page">
                    <ChevronRight aria-hidden />
                  </PageLink>
                </nav>
              ) : null}
            </>
          ) : undefined
        }
      >
        {entries.length === 0 ? (
          <EmptyState
            bare
            title={filtered ? "No activity matches these filters" : kind === "sessions" ? "No sign-ins yet" : "No activity yet"}
            description={
              filtered
                ? "Try a wider date range or clear the filters."
                : "Changes to payments, plans, consultants, users and roles will be listed here."
            }
          />
        ) : (
          <AuditFeed entries={entries} />
        )}
      </DataTableShell>
    </div>
  );
}

function PageLink({ href, label, children }: { href: string | null; label: string; children: React.ReactNode }) {
  const classes = buttonVariants({ variant: "outline", size: "icon-sm" });
  if (!href) {
    return (
      <span aria-disabled aria-label={label} className={cn(classes, "pointer-events-none opacity-50")}>
        {children}
      </span>
    );
  }
  return (
    <Link href={href} aria-label={label} className={classes}>
      {children}
    </Link>
  );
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
