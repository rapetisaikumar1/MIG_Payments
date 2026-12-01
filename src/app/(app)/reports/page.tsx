import Link from "next/link";
import Form from "next/form";
import { Download } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell, SearchInput, ToolbarGroup, ToolbarRangeSeparator, toolbarClasses } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { LinkTabs } from "@/components/link-tabs";
import { Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { StatCard, StatGrid } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { VerificationBadge } from "@/components/verification-badge";
import { formatDisplayDate } from "@/lib/dates";
import { STATUS_LABELS } from "@/lib/instalment-status";
import { filtersFromSearch, filtersToQuery } from "@/lib/report-filters";
import { runReport } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { requirePagePermission } from "@/lib/session";
import { firstParam } from "@/lib/search-params";

export const metadata = { title: "Reports" };

const VIEWS = [
  { id: "received", label: "Received" },
  { id: "missed", label: "Missed and overdue" },
  { id: "all", label: "All instalments" },
  { id: "closed", label: "Closed early" },
] as const;

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePagePermission("report:view");
  const canExport = can(user, "report:export");
  const raw = await searchParams;
  const params = new URLSearchParams();
  // A repeated key keeps its first value, as URLSearchParams.get does in the CSV export.
  for (const [key, value] of Object.entries(raw)) {
    const first = firstParam(value);
    if (first !== undefined) params.set(key, first);
  }
  const filters = filtersFromSearch(params);
  const report = await runReport(filters);
  const query = filtersToQuery(filters);
  const currencies = filters.currency ? [filters.currency] : (["USD", "CAD"] as const);

  const viewHref = (id: (typeof VIEWS)[number]["id"]) =>
    id === "received"
      ? "/reports?view=received"
      : id === "missed"
        ? "/reports?view=missed"
        : id === "closed"
          ? "/reports?view=closed&basis=due"
          : "/reports?view=all&basis=due";

  return (
    <div>
      <PageHeader
        title={
          filters.view === "missed"
            ? "Missed and overdue"
            : filters.view === "all"
              ? "All instalments"
              : filters.view === "closed"
                ? "Closed early"
                : "Payments received"
        }
        description="USD and CAD are totaled on their own. A partial payment that is past its due date counts as missed."
        actions={
          canExport ? (
            <a href={`/api/reports/export?${query}`} className={buttonVariants({ variant: "outline" })}>
              <Download aria-hidden data-icon="inline-start" />
              Export CSV
            </a>
          ) : undefined
        }
      />
      <LinkTabs
        label="Report views"
        active={filters.view}
        items={VIEWS.map((view) => ({ id: view.id, label: view.label, href: viewHref(view.id) }))}
        className="mb-5"
      />
      <div className="grid gap-2">
        {currencies.map((currency) => {
          const bucket = report.totals[currency];
          return (
            <StatGrid key={currency} columns={6}>
              <StatCard
                label={`Received · ${currency}`}
                value={<Money cents={bucket.receivedCents} currency={currency} />}
                hint={`${bucket.count} ${bucket.count === 1 ? "row" : "rows"}`}
              />
              <StatCard label="Due" value={<Money cents={bucket.dueCents} currency={currency} />} />
              <StatCard
                label="Outstanding"
                value={<Money cents={bucket.outstandingCents} currency={currency} />}
                tone={bucket.outstandingCents ? "danger" : "default"}
              />
              <StatCard label="Confirmed" value={<Money cents={bucket.confirmedCents} currency={currency} />} />
              <StatCard label="Unverified" value={<Money cents={bucket.unverifiedCents} currency={currency} />} />
              <StatCard label="Written off" value={<Money cents={bucket.writtenOffCents} currency={currency} />} />
            </StatGrid>
          );
        })}
      </div>
      <DataTableShell
        className="mt-5"
        toolbar={
          <Form className={toolbarClasses} action="/reports">
            <input type="hidden" name="view" value={filters.view} />
            <NativeSelect id="report-basis" name="basis" defaultValue={filters.basis} aria-label="Date field" selectClassName="w-full">
              <option value="received">Date received</option>
              <option value="due">Due date</option>
            </NativeSelect>
            <ToolbarGroup full>
              <Input id="report-from" type="date" name="from" defaultValue={filters.from ?? ""} aria-label="From" className="tabular sm:w-[8.5rem]" />
              <ToolbarRangeSeparator />
              <Input id="report-to" type="date" name="to" defaultValue={filters.to ?? ""} aria-label="To" className="tabular sm:w-[8.5rem]" />
            </ToolbarGroup>
            <NativeSelect id="report-status" name="status" defaultValue={filters.status ?? ""} aria-label="Status" selectClassName="w-full">
              <option value="">Any status</option>
              <option value="PAID">{STATUS_LABELS.PAID}</option>
              <option value="PARTIAL">{STATUS_LABELS.PARTIAL}</option>
              <option value="MISSED">{STATUS_LABELS.MISSED}</option>
              <option value="PENDING">{STATUS_LABELS.PENDING}</option>
              <option value="WAIVED">{STATUS_LABELS.WAIVED}</option>
            </NativeSelect>
            <NativeSelect id="report-currency" name="currency" defaultValue={filters.currency ?? ""} aria-label="Currency" selectClassName="w-full">
              <option value="">USD and CAD</option>
              <option value="USD">USD</option>
              <option value="CAD">CAD</option>
            </NativeSelect>
            <SearchInput id="report-q" name="q" defaultValue={filters.q ?? ""} placeholder="Name, phone, email" aria-label="Consultant" wrapperClassName="sm:w-auto sm:min-w-44 sm:max-w-64 sm:flex-1" />
            <Button type="submit" variant="outline">
              Filter
            </Button>
          </Form>
        }
        footer={
          report.rows.length ? (
            <>
              <span className="tabular">
                {report.rows.length} {report.rows.length === 1 ? "instalment" : "instalments"}
              </span>
              {canExport ? (
                <a href={`/api/reports/export?${query}`} className="font-medium text-primary hover:underline">
                  Export CSV
                </a>
              ) : null}
            </>
          ) : undefined
        }
      >
        {report.rows.length === 0 ? (
          <EmptyState
            bare
            title="Nothing in this filter"
            description="Widen the dates, or switch between received and missed."
          />
        ) : (
          <>
          <ul className="divide-y divide-border md:hidden">
            {report.rows.map((row) => (
              <li key={row.instalmentId} className="grid grid-cols-1 gap-1.5 px-4 py-3 text-[13px]">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/consultants/${row.consultantId}`} className="font-medium hover:underline">
                      {row.consultantName}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground" title={`${row.planLabel} · #${row.sequence}`}>
                      {row.planLabel} <span className="text-subtle-foreground">·</span> <span className="tabular">#{row.sequence}</span>
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <Money cents={row.amountReceivedCents} currency={row.currency} className="font-medium" />
                    <p className="text-xs text-muted-foreground tabular">
                      of <Money cents={row.amountDueCents} currency={row.currency} />
                    </p>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground tabular">
                  Due {formatDisplayDate(row.dueDate)}
                  {row.dateReceived ? ` · Received ${formatDisplayDate(row.dateReceived)}` : ""}
                  {row.method ? ` · ${row.method}` : ""}
                </p>
                <div className="flex flex-wrap items-start gap-1.5">
                  <StatusBadge status={row.status} />
                  {row.verificationStatus === "NONE" ? null : (
                    <VerificationBadge
                      status={row.verificationStatus}
                      verifier={row.verifiedByName}
                      verifiedAt={row.verifiedAt}
                      reason={row.rejectionReason}
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
          <Table className="max-md:hidden">
            <TableHeader>
              <TableRow>
                <TableHead>Consultant</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead className="text-right tabular">Due amount</TableHead>
                <TableHead className="text-right tabular">Received</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Verification</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.rows.map((row) => (
                <TableRow key={row.instalmentId}>
                  <TableCell className="max-w-60 min-w-40">
                    <Link href={`/consultants/${row.consultantId}`} className="font-medium hover:underline">
                      {row.consultantName}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground" title={`${row.phone} · ${row.email}`}>
                      {row.phone} · {row.email}
                    </p>
                  </TableCell>
                  <TableCell className="max-w-56 min-w-36">
                    <span className="block truncate" title={`${row.planLabel} · #${row.sequence}`}>
                      {row.planLabel}
                    </span>
                    <span className="block text-xs text-muted-foreground tabular">#{row.sequence}</span>
                  </TableCell>
                  <TableCell className="text-right tabular">
                    <Money cents={row.amountDueCents} currency={row.currency} />
                    <span className="block text-xs text-muted-foreground">Due {formatDisplayDate(row.dueDate)}</span>
                  </TableCell>
                  <TableCell className="text-right tabular">
                    <Money cents={row.amountReceivedCents} currency={row.currency} className="font-medium" />
                    <span className="block text-xs text-muted-foreground">
                      {row.dateReceived ? formatDisplayDate(row.dateReceived) : "—"}
                      {row.method ? ` · ${row.method}` : ""}
                    </span>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={row.status} />
                  </TableCell>
                  <TableCell className="min-w-40">
                    {row.verificationStatus === "NONE" ? (
                      <span className="text-subtle-foreground">—</span>
                    ) : (
                      <VerificationBadge
                        status={row.verificationStatus}
                        verifier={row.verifiedByName}
                        verifiedAt={row.verifiedAt}
                        reason={row.rejectionReason}
                      />
                    )}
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
