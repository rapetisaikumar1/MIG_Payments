import type { Prisma } from "@prisma/client";
import Form from "next/form";
import { History, SearchX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell, SearchInput } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { appTimeZone, formatTimestamp, isDateOnly } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { requirePagePermission } from "@/lib/session";
import { cn } from "cn";

export const metadata = { title: "Audit log" };

const PAGE_SIZE = 200;
const SYSTEM_ACTOR = "system";

type AuditSearch = { q?: string; actor?: string; action?: string; entity?: string; from?: string; to?: string };

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<AuditSearch>;
}) {
  await requirePagePermission("audit:view");
  const params = await searchParams;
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

  const [entries, actors, actions, entities] = await Promise.all([
    prisma.auditLog.findMany({
      where: filters.length ? { AND: filters } : undefined,
      orderBy: { createdAt: "desc" },
      take: PAGE_SIZE,
    }),
    prisma.auditLog.findMany({
      distinct: ["actorEmail"],
      select: { actorEmail: true, actorName: true },
      orderBy: { actorEmail: "asc" },
    }),
    prisma.auditLog.findMany({ distinct: ["action"], select: { action: true }, orderBy: { action: "asc" } }),
    prisma.auditLog.findMany({ distinct: ["entityType"], select: { entityType: true }, orderBy: { entityType: "asc" } }),
  ]);
  const filtered = Boolean(term || params.actor || params.action || params.entity || from || to);

  return (
    <div>
      <PageHeader
        eyebrow="History"
        title="Audit log"
        description="Who changed a payment, plan, or account, and when."
      />
      <DataTableShell
        toolbar={
          <Form className="grid grid-cols-2 gap-3 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))_minmax(0,0.9fr)_minmax(0,0.9fr)_auto] lg:items-end" action="/audit">
            <FormField label="Search" htmlFor="audit-q" className="col-span-2 lg:col-span-1">
              <SearchInput
                id="audit-q"
                name="q"
                defaultValue={params.q ?? ""}
                placeholder="Summary, person, or record"
                wrapperClassName="sm:w-full"
              />
            </FormField>
            <FormField className="max-sm:col-span-2" label="Person" htmlFor="audit-actor">
              <NativeSelect id="audit-actor" name="actor" defaultValue={params.actor ?? ""} className="w-full" selectClassName="w-full">
                <option value="">Anyone</option>
                {actors.map((actor) => (
                  <option key={actor.actorEmail ?? SYSTEM_ACTOR} value={actor.actorEmail ?? SYSTEM_ACTOR}>
                    {actor.actorEmail ? actor.actorName || actor.actorEmail : "System"}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField className="max-sm:col-span-2" label="Action" htmlFor="audit-action">
              <NativeSelect id="audit-action" name="action" defaultValue={params.action ?? ""} className="w-full" selectClassName="w-full">
                <option value="">Any action</option>
                {actions.map(({ action }) => (
                  <option key={action} value={action}>
                    {humanize(action)}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField className="max-sm:col-span-2" label="Record type" htmlFor="audit-entity">
              <NativeSelect id="audit-entity" name="entity" defaultValue={params.entity ?? ""} className="w-full" selectClassName="w-full">
                <option value="">Any record</option>
                {entities.map(({ entityType }) => (
                  <option key={entityType} value={entityType}>
                    {splitWords(entityType)}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField label="From" htmlFor="audit-from">
              <Input id="audit-from" type="date" name="from" defaultValue={from} />
            </FormField>
            <FormField label="To" htmlFor="audit-to">
              <Input id="audit-to" type="date" name="to" defaultValue={to} />
            </FormField>
            <div className="col-span-2 flex gap-2 lg:col-span-1">
              <Button type="submit" variant="outline" className="flex-1 lg:flex-none">
                Filter
              </Button>
              {filtered ? (
                <a href="/audit" className={cn(buttonVariants({ variant: "ghost" }), "flex-1 lg:flex-none")}>
                  Clear
                </a>
              ) : null}
            </div>
          </Form>
        }
        footer={
          entries.length ? (
            <span className="tabular">
              {entries.length === PAGE_SIZE ? `Showing the latest ${PAGE_SIZE} entries` : `${entries.length} ${entries.length === 1 ? "entry" : "entries"}`}
              {filtered ? " matching these filters" : ""}
            </span>
          ) : undefined
        }
      >
        {entries.length === 0 ? (
          <EmptyState
            bare
            icon={filtered ? SearchX : History}
            title="No matching activity yet."
            description={filtered ? "Try a wider date range or clear the filters." : "Changes to payments, plans, and accounts will be listed here."}
          />
        ) : (
          <>
            <ul className="divide-y divide-border md:hidden">
              {entries.map((entry) => (
                <li key={entry.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Badge variant={actionVariant(entry.action)}>{humanize(entry.action)}</Badge>
                    <span className="text-xs text-muted-foreground">{splitWords(entry.entityType)}</span>
                    <span className="ml-auto text-xs text-muted-foreground tabular">{formatTimestamp(entry.createdAt)}</span>
                  </div>
                  <p className="mt-1.5 text-[13px] leading-relaxed break-words">{entry.summary}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {entry.actorName || "System"} · {entry.actorEmail || "no email"}
                  </p>
                  <ChangeDetails before={entry.before} after={entry.after} />
                </li>
              ))}
            </ul>
            <Table className="min-w-[860px] max-md:hidden">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-44">Time</TableHead>
                  <TableHead className="w-52">Person</TableHead>
                  <TableHead className="w-28">Action</TableHead>
                  <TableHead className="w-36">Record</TableHead>
                  <TableHead>Summary</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((entry) => (
                  <TableRow key={entry.id} className="align-top">
                    <TableCell className="text-[13px] text-muted-foreground tabular">{formatTimestamp(entry.createdAt)}</TableCell>
                    <TableCell>
                      <p className="text-[13px] font-medium">{entry.actorName || "System"}</p>
                      <p className="text-xs text-muted-foreground">{entry.actorEmail || "no email"}</p>
                    </TableCell>
                    <TableCell>
                      <Badge variant={actionVariant(entry.action)}>{humanize(entry.action)}</Badge>
                    </TableCell>
                    <TableCell className="text-[13px]">{splitWords(entry.entityType)}</TableCell>
                    <TableCell className="min-w-80 whitespace-normal">
                      <p className="text-[13px] leading-relaxed">{entry.summary}</p>
                      <ChangeDetails before={entry.before} after={entry.after} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </DataTableShell>
    </div>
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

type BadgeVariant = "success" | "danger" | "info" | "warning" | "violet" | "neutral" | "primary" | "secondary";

function actionVariant(action: string): BadgeVariant {
  switch (action) {
    case "CREATE":
    case "CONFIRM":
    case "ACTIVATE":
      return "success";
    case "DELETE":
    case "REJECT":
    case "DEACTIVATE":
      return "danger";
    case "UPDATE":
    case "ATTACH":
      return "info";
    case "CLOSE":
    case "ARCHIVE":
      return "warning";
    case "REOPEN":
    case "RESTORE":
      return "primary";
    case "SYNC":
    case "BACKUP":
      return "violet";
    case "LOGIN":
    case "LOGOUT":
      return "neutral";
    default:
      return "secondary";
  }
}

/** "DEACTIVATE" -> "Deactivate", "PASSWORD_RESET" -> "Password reset". */
function humanize(value: string) {
  const words = value.replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** "PaymentPlan" -> "Payment plan". */
function splitWords(value: string) {
  return humanize(value.replace(/([a-z])([A-Z])/g, "$1 $2"));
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
    <details className="group mt-1.5">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-sm text-xs font-medium text-primary outline-none select-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/25 [&::-webkit-details-marker]:hidden">
        <span className="group-open:hidden">Show changes</span>
        <span className="hidden group-open:inline">Hide changes</span>
      </summary>
      {objects && keys.length ? (
        <div className="mt-2 overflow-x-auto rounded-md border border-border">
          <table className="w-full text-xs">
            <thead className="bg-muted/60 text-left text-muted-foreground">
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
                      <td className={cn("px-2.5 py-1.5 break-all", changed && "text-danger line-through decoration-danger/40")}>{show(prev)}</td>
                    ) : null}
                    {after !== null ? (
                      <td className={cn("px-2.5 py-1.5 break-all", changed && "font-medium text-success")}>{show(next)}</td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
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
      <pre className="max-h-64 overflow-auto rounded-md border border-border bg-muted/50 p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all">
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}
