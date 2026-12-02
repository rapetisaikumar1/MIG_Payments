import Link from "next/link";
import { ChevronLeft, ChevronRight, Info } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { QuickUpdateTable } from "@/components/quick-update-table";
import { Money } from "@/components/money";
import { StatCard, StatGrid } from "@/components/stat-card";
import { currentMonthISO, formatMonthLabel, isMonth, shiftMonth, todayISO } from "@/lib/dates";
import { listMonthInstalments } from "@/lib/queries";
import { listActivePaymentMethodNames } from "@/lib/services/payment-methods";
import { can } from "@/lib/permissions";
import { requirePagePermission } from "@/lib/session";
import { firstParams, type SearchParamValue } from "@/lib/search-params";

export const metadata = { title: "This month" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, SearchParamValue>>;
}) {
  const params = firstParams(await searchParams, ["month"] as const);
  const requested = params.month && isMonth(params.month) ? params.month : currentMonthISO();
  const user = await requirePagePermission("dashboard:view");
  const [rows, methods] = await Promise.all([listMonthInstalments(requested), listActivePaymentMethodNames()]);
  const canRecord = user ? can(user, "payment:record") : false;
  const totals = { USD: 0, CAD: 0, receivedUSD: 0, receivedCAD: 0, missed: 0 };
  for (const row of rows) {
    if (row.currency === "USD") {
      totals.USD += row.amountDueCents;
      totals.receivedUSD += row.amountReceivedCents;
    } else {
      totals.CAD += row.amountDueCents;
      totals.receivedCAD += row.amountReceivedCents;
    }
    if (row.status === "MISSED") totals.missed += 1;
  }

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
      <StatGrid className="mb-5">
        <StatCard
          label="Due · USD"
          value={<Money cents={totals.USD} currency="USD" />}
          hint={
            <>
              Received <Money cents={totals.receivedUSD} currency="USD" />
            </>
          }
        />
        <StatCard
          label="Due · CAD"
          value={<Money cents={totals.CAD} currency="CAD" />}
          hint={
            <>
              Received <Money cents={totals.receivedCAD} currency="CAD" />
            </>
          }
        />
        <StatCard
          label="Missed in this month"
          value={String(totals.missed)}
          tone={totals.missed ? "danger" : "default"}
          hint={`${rows.length} instalments on the list`}
        />
      </StatGrid>
      {!canRecord ? (
        <Alert variant="info" className="mb-5">
          <Info />
          <AlertDescription>You can review this month. Recording payments needs an accounts role.</AlertDescription>
        </Alert>
      ) : null}
      <QuickUpdateTable rows={rows} canRecord={canRecord} today={todayISO()} methods={methods} />
    </div>
  );
}
