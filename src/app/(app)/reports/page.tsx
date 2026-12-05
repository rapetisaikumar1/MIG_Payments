import Link from "next/link";
import Form from "next/form";
import { Download } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { DataTableShell, SearchInput, ToolbarGroup, ToolbarRangeSeparator, toolbarClasses } from "@/components/data-table-shell";
import { AccountTotals } from "@/components/account-totals";
import { LinkTabs } from "@/components/link-tabs";
import { PageHeader } from "@/components/page-header";
import { totalsByAccount } from "@/lib/actual-payment-totals";
import { STATUS_LABELS } from "@/lib/instalment-status";
import { filtersFromSearch, filtersToQuery } from "@/lib/report-filters";
import { runReport, type ReportFilters } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { loadEarly, requirePagePermission } from "@/lib/session";
import { currencyOptions, listActiveCurrencies } from "@/lib/services/currencies";
import { firstParam } from "@/lib/search-params";
import { ReportPeriodBar } from "./report-period-bar";
import { ReportSummary } from "./report-summary";
import { ReportEmptyState, ReportTable } from "./report-table";

export const metadata = { title: "Reports" };

type View = ReportFilters["view"];

const VIEWS: readonly { id: View; label: string; href: string; description: string }[] = [
  {
    id: "received",
    label: "Received",
    href: "/reports?view=received",
    description: "Money received from consultants. Each currency is totaled separately.",
  },
  {
    id: "missed",
    label: "Missed and overdue",
    href: "/reports?view=missed",
    description: "Instalments past their due date and not paid in full, including partial payments.",
  },
  {
    id: "all",
    label: "All instalments",
    href: "/reports?view=all&basis=due",
    description: "Every instalment in the period, paid or not.",
  },
  {
    id: "closed",
    label: "Closed early",
    href: "/reports?view=closed&basis=due",
    description: "Instalments on plans that were closed early, with any amount written off.",
  },
];

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const params = new URLSearchParams();
  // A repeated key keeps its first value, as URLSearchParams.get does in the CSV export.
  for (const [key, value] of Object.entries(raw)) {
    const first = firstParam(value);
    if (first !== undefined) params.set(key, first);
  }
  const filters = filtersFromSearch(params);
  // Loaded alongside the session check; used only once the check has passed.
  const reportLoad = loadEarly(runReport(filters));
  const currenciesLoad = loadEarly(listActiveCurrencies());
  const user = await requirePagePermission("report:view");
  const canExport = can(user, "report:export");
  const [report, currencies] = await Promise.all([reportLoad, currenciesLoad]);
  const query = filtersToQuery(filters);
  const view = VIEWS.find((item) => item.id === filters.view) ?? VIEWS[0];
  const isMissed = filters.view === "missed";
  const narrowed = Boolean(filters.q || filters.status || filters.currency);
  const count = report.rows.length;
  // Reference only, over exactly the rows shown below; never part of the report totals.
  const accountTotals = totalsByAccount(report.rows.flatMap((row) => row.actualPayments));

  return (
    <div>
      <PageHeader
        title="Reports"
        description={view.description}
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
        items={VIEWS.map((item) => ({ id: item.id, label: item.label, href: item.href }))}
        className="mb-4"
      />
      <ReportPeriodBar filters={filters} className="mb-4" />
      <ReportSummary view={filters.view} totals={report.totals} currency={filters.currency ?? ""} className="mb-5" />
      <DataTableShell
        toolbar={
          <Form key={query} className={toolbarClasses} action="/reports">
            <input type="hidden" name="view" value={filters.view} />
            <SearchInput
              id="report-q"
              name="q"
              defaultValue={filters.q ?? ""}
              placeholder="Search name"
              aria-label="Consultant"
              wrapperClassName="sm:w-auto sm:min-w-52 sm:max-w-72 sm:flex-1"
            />
            <ToolbarGroup full>
              <Input id="report-from" type="date" name="from" defaultValue={filters.from ?? ""} aria-label="From" className="tabular sm:w-[8.5rem]" />
              <ToolbarRangeSeparator />
              <Input id="report-to" type="date" name="to" defaultValue={filters.to ?? ""} aria-label="To" className="tabular sm:w-[8.5rem]" />
            </ToolbarGroup>
            {isMissed ? null : (
              <NativeSelect id="report-basis" name="basis" defaultValue={filters.basis} aria-label="Dates apply to" selectClassName="w-full">
                <option value="received">By date received</option>
                <option value="due">By due date</option>
              </NativeSelect>
            )}
            {isMissed ? null : (
              <NativeSelect id="report-status" name="status" defaultValue={filters.status ?? ""} aria-label="Status" selectClassName="w-full">
                <option value="">Any status</option>
                <option value="PAID">{STATUS_LABELS.PAID}</option>
                <option value="PARTIAL">{STATUS_LABELS.PARTIAL}</option>
                <option value="MISSED">{STATUS_LABELS.MISSED}</option>
                <option value="PENDING">{STATUS_LABELS.PENDING}</option>
                <option value="WAIVED">{STATUS_LABELS.WAIVED}</option>
              </NativeSelect>
            )}
            <NativeSelect id="report-currency" name="currency" defaultValue={filters.currency ?? ""} aria-label="Currency" selectClassName="w-full">
              <option value="">All currencies</option>
              {currencyOptions(currencies, filters.currency).map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </NativeSelect>
            <Button type="submit" variant="outline">
              Filter
            </Button>
            {narrowed ? (
              <Link href={view.href} className="inline-flex h-8 items-center px-1 text-[13px] font-medium text-muted-foreground hover:text-foreground">
                Clear
              </Link>
            ) : null}
          </Form>
        }
        footer={
          count ? (
            <span className="tabular">
              {count} {filters.view === "received" ? (count === 1 ? "payment" : "payments") : count === 1 ? "instalment" : "instalments"}
            </span>
          ) : undefined
        }
      >
        {count === 0 ? (
          <ReportEmptyState view={filters.view} filtered={narrowed || Boolean(filters.from || filters.to)} />
        ) : (
          <ReportTable view={filters.view} basis={filters.basis} rows={report.rows} />
        )}
      </DataTableShell>
      <AccountTotals totals={accountTotals} description="Entries on the instalments in this report. For reference only." />
    </div>
  );
}
