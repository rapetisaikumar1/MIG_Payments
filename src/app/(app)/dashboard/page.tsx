import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { QuickUpdateTable } from "@/components/quick-update-table";
import { Money } from "@/components/money";
import { currentMonthISO, formatMonthLabel, shiftMonth, todayISO } from "@/lib/dates";
import { listMonthInstalments } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { getSession } from "@/lib/session";
import { cn } from "cn";

export const metadata = { title: "This month" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const params = await searchParams;
  const requested = params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : currentMonthISO();
  const rows = await listMonthInstalments(requested);
  const user = await getSession();
  const canRecord = user ? can(user.role, "payment:record") : false;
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
          <div className="flex items-center gap-2">
            <Link
              href={`/dashboard?month=${shiftMonth(requested, -1)}`}
              className={cn(buttonVariants({ variant: "outline", size: "icon" }))}
              aria-label="Previous month"
            >
              <ChevronLeft />
            </Link>
            <Link
              href={`/dashboard?month=${currentMonthISO()}`}
              className={cn(buttonVariants({ variant: "outline", className: "h-8" }))}
            >
              Today
            </Link>
            <Link
              href={`/dashboard?month=${shiftMonth(requested, 1)}`}
              className={cn(buttonVariants({ variant: "outline", size: "icon" }))}
              aria-label="Next month"
            >
              <ChevronRight />
            </Link>
          </div>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <article className="rounded-2xl bg-card px-4 py-3 ring-1 ring-foreground/10">
          <p className="text-xs text-muted-foreground uppercase">Due · USD</p>
          <p className="font-display text-2xl">
            <Money cents={totals.USD} currency="USD" />
          </p>
          <p className="text-xs text-muted-foreground">
            Received <Money cents={totals.receivedUSD} currency="USD" />
          </p>
        </article>
        <article className="rounded-2xl bg-card px-4 py-3 ring-1 ring-foreground/10">
          <p className="text-xs text-muted-foreground uppercase">Due · CAD</p>
          <p className="font-display text-2xl">
            <Money cents={totals.CAD} currency="CAD" />
          </p>
          <p className="text-xs text-muted-foreground">
            Received <Money cents={totals.receivedCAD} currency="CAD" />
          </p>
        </article>
        <article className="rounded-2xl bg-card px-4 py-3 ring-1 ring-foreground/10">
          <p className="text-xs text-muted-foreground uppercase">Missed in this month</p>
          <p className="font-display text-2xl">{totals.missed}</p>
          <p className="text-xs text-muted-foreground">{rows.length} instalments on the list</p>
        </article>
      </div>
      {!canRecord ? (
        <p className="mb-3 text-sm text-muted-foreground">You can review this month. Recording payments needs an accounts role.</p>
      ) : null}
      <QuickUpdateTable rows={rows} canRecord={canRecord} today={todayISO()} />
    </div>
  );
}
