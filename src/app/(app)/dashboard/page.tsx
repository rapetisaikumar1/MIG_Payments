import Link from "next/link";
import { ChevronLeft, ChevronRight, Info } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { AccountTotals } from "@/components/account-totals";
import { PageHeader } from "@/components/page-header";
import { QuickUpdateTable } from "@/components/quick-update-table";
import { EmptyState } from "@/components/empty-state";
import { totalsByAccount } from "@/lib/actual-payment-totals";
import { currentMonthISO, formatMonthLabel, isMonth, shiftMonth, todayISO } from "@/lib/dates";
import { matchesMonthFilter, monthFilterHref, parseMonthFilter, summarizeMonth } from "@/lib/month-summary";
import { listMonthInstalments } from "@/lib/queries";
import { listActiveCurrencies } from "@/lib/services/currencies";
import { listActiveAccounts } from "@/lib/services/payment-methods";
import { can } from "@/lib/permissions";
import { loadEarly, requirePagePermission } from "@/lib/session";
import { firstParams, type SearchParamValue } from "@/lib/search-params";
import { MonthFilterBar, MonthSummaryStrip } from "./month-summary";

export const metadata = { title: "This month" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, SearchParamValue>>;
}) {
  const params = firstParams(await searchParams, ["month", "currency", "show"] as const);
  const requested = params.month && isMonth(params.month) ? params.month : currentMonthISO();
  // Loaded alongside the session check; used only once the check has passed.
  const pageLoad = loadEarly(
    Promise.all([listMonthInstalments(requested), listActiveAccounts(), listActiveCurrencies()]),
  );
  const user = await requirePagePermission("dashboard:view");
  const [rows, accounts, currencies] = await pageLoad;
  const methods = accounts.map((account) => account.name);
  const accountCurrencies = Object.fromEntries(
    accounts.flatMap((account) => (account.currency ? [[account.name, account.currency]] : [])),
  );
  const canRecord = user ? can(user, "payment:record") : false;
  // Totals always cover the whole month; the filter only narrows the list below them.
  const summary = summarizeMonth(rows);
  const filter = parseMonthFilter(params);
  const shownRows = filter ? rows.filter((row) => matchesMonthFilter(row, filter)) : rows;
  // Reference only, over every row of the month (not the filter); never part of the totals above.
  const accountTotals = totalsByAccount(rows.flatMap((row) => row.actualPayments));

  return (
    <div>
      <PageHeader
        title={
          <>
            {formatMonthLabel(requested)}
            <Badge variant="secondary" className="tabular">
              {rows.length}
            </Badge>
          </>
        }
        actions={
          <nav aria-label="Month" className="flex items-center gap-1.5">
            <Link
              href={`/dashboard?month=${shiftMonth(requested, -1)}`}
              className={buttonVariants({ variant: "outline", size: "icon" })}
              aria-label="Previous month"
            >
              <ChevronLeft />
            </Link>
            <Link href={`/dashboard?month=${currentMonthISO()}`} className={buttonVariants({ variant: "outline" })}>
              Today
            </Link>
            <Link
              href={`/dashboard?month=${shiftMonth(requested, 1)}`}
              className={buttonVariants({ variant: "outline", size: "icon" })}
              aria-label="Next month"
            >
              <ChevronRight />
            </Link>
          </nav>
        }
      />
      <MonthSummaryStrip month={requested} summary={summary} filter={filter} rowCount={rows.length} className="mb-5" />
      {!canRecord ? (
        <Alert variant="info" className="mb-5">
          <Info />
          <AlertDescription>You can review this month. Recording payments needs an accounts role.</AlertDescription>
        </Alert>
      ) : null}
      <MonthFilterBar month={requested} filter={filter} shown={shownRows.length} total={rows.length} className="mb-3" />
      {filter && rows.length > 0 && shownRows.length === 0 ? (
        <EmptyState
          title={filter.show === "outstanding" ? "Nothing left to pay" : filter.show === "received" ? "No payments received yet" : "Nothing due in this currency"}
          description={`No ${filter.currency} instalments match this filter in ${formatMonthLabel(requested)}.`}
          action={
            <Link href={monthFilterHref(requested, null)} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Show all
            </Link>
          }
        />
      ) : (
        <QuickUpdateTable
          rows={shownRows}
          canRecord={canRecord}
          today={todayISO()}
          methods={methods}
          accountCurrencies={accountCurrencies}
          currencies={currencies}
          currentUserId={user?.id ?? ""}
          canRemoveAny={user ? can(user, "payment:verify") : false}
        />
      )}
      <AccountTotals totals={accountTotals} description="Entries on this month's instalments. For reference only." />
    </div>
  );
}
