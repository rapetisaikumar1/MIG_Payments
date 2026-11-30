import Link from "next/link";
import { CalendarClock, ChevronLeft, ChevronRight, Info, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { QuickUpdateTable } from "@/components/quick-update-table";
import { Money } from "@/components/money";
import { StatCard, StatGrid } from "@/components/stat-card";
import { currentMonthISO, formatMonthLabel, shiftMonth, todayISO } from "@/lib/dates";
import { listMonthInstalments } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { requirePagePermission } from "@/lib/session";

export const metadata = { title: "This month" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const params = await searchParams;
  const requested = params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : currentMonthISO();
  const user = await requirePagePermission("dashboard:view");
  const rows = await listMonthInstalments(requested);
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
        eyebrow="Quick update"
        title={formatMonthLabel(requested)}
        description="Every instalment due this month. Record a receipt here without opening each consultant."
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
      <StatGrid className="mb-6 sm:grid-cols-3 xl:grid-cols-3">
        <StatCard
          label="Due · USD"
          value={<Money cents={totals.USD} currency="USD" />}
          icon={CalendarClock}
          tone="info"
          hint={
            <>
              Received <Money cents={totals.receivedUSD} currency="USD" />
            </>
          }
        />
        <StatCard
          label="Due · CAD"
          value={<Money cents={totals.CAD} currency="CAD" />}
          icon={CalendarClock}
          tone="info"
          hint={
            <>
              Received <Money cents={totals.receivedCAD} currency="CAD" />
            </>
          }
        />
        <StatCard
          label="Missed in this month"
          value={String(totals.missed)}
          icon={TriangleAlert}
          tone={totals.missed ? "danger" : "default"}
          hint={`${rows.length} instalments on the list`}
        />
      </StatGrid>
      {!canRecord ? (
        <Alert variant="info" className="mb-4">
          <Info />
          <AlertDescription>You can review this month. Recording payments needs an accounts role.</AlertDescription>
        </Alert>
      ) : null}
      <QuickUpdateTable rows={rows} canRecord={canRecord} today={todayISO()} />
    </div>
  );
}
