import Link from "next/link";
import Form from "next/form";
import { Download, SearchX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell, SearchInput } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { FormField } from "@/components/form-field";
import { LinkTabs } from "@/components/link-tabs";
import { Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { VerificationBadge } from "@/components/verification-badge";
import { formatDisplayDate } from "@/lib/dates";
import { STATUS_LABELS } from "@/lib/instalment-status";
import { filtersFromSearch, filtersToQuery } from "@/lib/report-filters";
import { runReport } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { requirePagePermission } from "@/lib/session";
import { cn } from "cn";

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
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") params.set(key, value);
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
        eyebrow="Ledger"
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
        className="mb-6"
      />
      <div className={cn("grid gap-3", currencies.length > 1 && "lg:grid-cols-2")}>
        {currencies.map((currency) => {
          const bucket = report.totals[currency];
          return (
            <article key={currency} className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
              <div className="flex items-start justify-between gap-3 px-4 pt-4">
                <div>
                  <p className="text-[13px] font-medium text-muted-foreground">Received · {currency} only</p>
                  <p className="mt-1 text-2xl leading-tight font-semibold tracking-[-0.02em]">
                    <Money cents={bucket.receivedCents} currency={currency} />
                  </p>
                </div>
                <Badge variant="secondary" className="tabular">
                  {bucket.count} {bucket.count === 1 ? "row" : "rows"}
                </Badge>
              </div>
              <dl
                className={cn(
                  "mt-4 grid grid-cols-2 gap-px border-t border-border bg-border",
                  currencies.length > 1 ? "sm:grid-cols-3 2xl:grid-cols-5" : "sm:grid-cols-5",
                )}
              >
                <Metric label="Due">
                  <Money cents={bucket.dueCents} currency={currency} />
                </Metric>
                <Metric label="Outstanding" tone={bucket.outstandingCents ? "danger" : undefined}>
                  <Money cents={bucket.outstandingCents} currency={currency} />
                </Metric>
                <Metric label="Confirmed" tone="success">
                  <Money cents={bucket.confirmedCents} currency={currency} />
                </Metric>
                <Metric label="Unverified" tone={bucket.unverifiedCents ? "violet" : undefined}>
                  <Money cents={bucket.unverifiedCents} currency={currency} />
                </Metric>
                <Metric label="Written off" className={currencies.length > 1 ? "sm:max-2xl:col-span-2" : undefined}>
                  <Money cents={bucket.writtenOffCents} currency={currency} />
                </Metric>
              </dl>
            </article>
          );
        })}
      </div>
      <DataTableShell
        className="mt-6"
        toolbar={
          <Form className="grid grid-cols-2 gap-3 lg:grid-cols-[repeat(5,minmax(0,1fr))_minmax(0,1.5fr)_auto] lg:items-end" action="/reports">
            <input type="hidden" name="view" value={filters.view} />
            <FormField label="From" htmlFor="report-from">
              <Input id="report-from" type="date" name="from" defaultValue={filters.from ?? ""} />
            </FormField>
            <FormField label="To" htmlFor="report-to">
              <Input id="report-to" type="date" name="to" defaultValue={filters.to ?? ""} />
            </FormField>
            <FormField className="max-sm:col-span-2" label="Date field" htmlFor="report-basis">
              <NativeSelect id="report-basis" name="basis" defaultValue={filters.basis} className="w-full" selectClassName="w-full">
                <option value="received">Date received</option>
                <option value="due">Due date</option>
              </NativeSelect>
            </FormField>
            <FormField className="max-sm:col-span-2" label="Status" htmlFor="report-status">
              <NativeSelect id="report-status" name="status" defaultValue={filters.status ?? ""} className="w-full" selectClassName="w-full">
                <option value="">Any</option>
                <option value="PAID">{STATUS_LABELS.PAID}</option>
                <option value="PARTIAL">{STATUS_LABELS.PARTIAL}</option>
                <option value="MISSED">{STATUS_LABELS.MISSED}</option>
                <option value="PENDING">{STATUS_LABELS.PENDING}</option>
                <option value="WAIVED">{STATUS_LABELS.WAIVED}</option>
              </NativeSelect>
            </FormField>
            <FormField className="max-sm:col-span-2" label="Currency" htmlFor="report-currency">
              <NativeSelect id="report-currency" name="currency" defaultValue={filters.currency ?? ""} className="w-full" selectClassName="w-full">
                <option value="">USD and CAD</option>
                <option value="USD">USD</option>
                <option value="CAD">CAD</option>
              </NativeSelect>
            </FormField>
            <FormField className="max-sm:col-span-2" label="Consultant" htmlFor="report-q">
              <SearchInput id="report-q" name="q" defaultValue={filters.q ?? ""} placeholder="Name, phone, email" wrapperClassName="sm:w-full" />
            </FormField>
            <Button type="submit" variant="outline" className="col-span-2 lg:col-span-1">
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
            icon={SearchX}
            title="Nothing in this filter"
            description="Widen the dates, or switch between received and missed."
          />
        ) : (
          <Table>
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
                <TableRow key={row.instalmentId} className="align-top">
                  <TableCell className="max-w-52 min-w-40 whitespace-normal">
                    <Link href={`/consultants/${row.consultantId}`} className="font-medium hover:underline">
                      {row.consultantName}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground" title={`${row.phone} · ${row.email}`}>
                      {row.phone} · {row.email}
                    </p>
                  </TableCell>
                  <TableCell className="max-w-44 min-w-36 whitespace-normal">
                    <span className="text-[13px]">{row.planLabel}</span>
                    <span className="block text-xs text-muted-foreground">#{row.sequence}</span>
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
                  <TableCell className="whitespace-normal">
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
        )}
      </DataTableShell>
    </div>
  );
}

function Metric({
  label,
  tone,
  className,
  children,
}: {
  label: string;
  tone?: "success" | "danger" | "violet";
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("bg-card px-4 py-3 max-sm:last:col-span-2", className)}>
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {tone ? (
          <span
            aria-hidden
            className={cn(
              "size-1.5 rounded-full",
              tone === "success" ? "bg-success" : tone === "danger" ? "bg-danger" : "bg-violet",
            )}
          />
        ) : null}
        {label}
      </dt>
      <dd className="mt-0.5 text-sm font-medium tabular">{children}</dd>
    </div>
  );
}
