import Link from "next/link";
import { ArrowRight, ClipboardCheck } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { Money } from "@/components/money";
import { PageHeader, SectionHeader } from "@/components/page-header";
import { StatCard, StatGrid } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { formatDisplayDate, formatMonthLabel } from "@/lib/dates";
import { getOverview } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { requirePagePermission } from "@/lib/session";

export const metadata = { title: "Overview" };

export default async function OverviewPage() {
  const user = await requirePagePermission("dashboard:view");
  const overview = await getOverview();
  const monthLabel = formatMonthLabel(overview.month);

  return (
    <div>
      <PageHeader
        title="Overview"
        meta={<span className="tabular">{formatDisplayDate(overview.today)}</span>}
        actions={
          <>
            <Link href="/reports" className={buttonVariants({ variant: "outline" })}>
              Reports
            </Link>
            <Link href="/dashboard" className={buttonVariants()}>
              Open this month
              <ArrowRight aria-hidden data-icon="inline-end" />
            </Link>
          </>
        }
      />

      {user && can(user, "payment:verify") && overview.pendingVerification > 0 ? (
        <Alert variant="violet" className="mb-5">
          <ClipboardCheck />
          <AlertDescription className="text-foreground">
            {overview.pendingVerification} payment{overview.pendingVerification === 1 ? "" : "s"} waiting for verification.{" "}
            <Link href="/verification">Open the queue</Link>
          </AlertDescription>
        </Alert>
      ) : null}

      <StatGrid>
        <StatCard
          label="Due this month"
          value={String(overview.dueCount)}
          href="/dashboard"
          hint={
            <>
              {monthLabel} · <Money cents={overview.dueThisMonth.USD} currency="USD" /> ·{" "}
              <Money cents={overview.dueThisMonth.CAD} currency="CAD" />
            </>
          }
        />
        <StatCard
          label="Received · USD"
          value={<Money cents={overview.receivedThisMonth.USD} currency="USD" />}
          hint="Date received this month"
        />
        <StatCard
          label="Received · CAD"
          value={<Money cents={overview.receivedThisMonth.CAD} currency="CAD" />}
          hint="Kept separate from USD"
        />
        <StatCard
          label="Overdue instalments"
          value={String(overview.missedCount)}
          tone={overview.missedCount ? "danger" : "default"}
          href="/reports?view=missed"
          hint={
            overview.missedCount ? (
              <>
                Outstanding <Money cents={overview.outstandingMissed.USD} currency="USD" /> ·{" "}
                <Money cents={overview.outstandingMissed.CAD} currency="CAD" />
              </>
            ) : (
              "Past due and not fully paid"
            )
          }
        />
      </StatGrid>

      <section className="mt-8">
        <SectionHeader
          title={
            <>
              Needs attention
              {overview.missedCount ? (
                <Badge variant="secondary" className="tabular">
                  {overview.missedCount}
                </Badge>
              ) : null}
            </>
          }
          description="Overdue instalments, oldest first."
          actions={
            <Link href="/reports?view=missed" className="text-[13px] font-medium text-primary hover:underline">
              Full missed report
            </Link>
          }
        />
        <DataTableShell
          footer={
            overview.missed.length ? (
              <>
                <span className="tabular">
                  Showing {overview.missed.length} of {overview.missedCount} overdue
                </span>
                <Link href="/reports?view=missed" className="font-medium text-primary hover:underline">
                  View all
                </Link>
              </>
            ) : undefined
          }
        >
          {overview.missed.length === 0 ? (
            <EmptyState
              bare
              title="All caught up"
              description="No overdue instalments. Everything due before today is paid in full."
            />
          ) : (
            <>
              <ul className="divide-y divide-border sm:hidden">
                {overview.missed.map((row) => (
                  <li key={row.instalmentId} className="flex items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <Link href={`/consultants/${row.consultantId}`} className="text-[13px] font-medium hover:underline">
                        {row.consultantName}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground" title={`${row.planLabel} · #${row.sequence}`}>
                        {row.planLabel} · #{row.sequence}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        <span className="tabular">Due {formatDisplayDate(row.dueDate)}</span>{" "}
                        <span className="text-subtle-foreground">·</span>{" "}
                        <a className="tabular hover:text-foreground hover:underline" href={`tel:${row.phone}`}>
                          {row.phone}
                        </a>
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Money cents={row.outstandingCents} currency={row.currency} className="text-[13px] font-medium" />
                      <StatusBadge status={row.status} />
                    </div>
                  </li>
                ))}
              </ul>
              <Table className="max-sm:hidden">
                <TableHeader>
                  <TableRow>
                    <TableHead>Consultant</TableHead>
                    <TableHead>Plan</TableHead>
                    <TableHead>Due</TableHead>
                    <TableHead className="text-right">Outstanding</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Contact</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {overview.missed.map((row) => (
                    <TableRow key={row.instalmentId}>
                      <TableCell>
                        <Link href={`/consultants/${row.consultantId}`} className="font-medium hover:underline">
                          {row.consultantName}
                        </Link>
                      </TableCell>
                      <TableCell className="max-w-72 text-muted-foreground">
                        <span className="block truncate" title={`${row.planLabel} · #${row.sequence}`}>
                          {row.planLabel} <span className="text-subtle-foreground">·</span> <span className="tabular">#{row.sequence}</span>
                        </span>
                      </TableCell>
                      <TableCell className="tabular">{formatDisplayDate(row.dueDate)}</TableCell>
                      <TableCell className="text-right font-medium tabular">
                        <Money cents={row.outstandingCents} currency={row.currency} />
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={row.status} />
                      </TableCell>
                      <TableCell className="max-w-80 text-muted-foreground">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <a className="shrink-0 tabular hover:text-foreground hover:underline" href={`tel:${row.phone}`}>
                            {row.phone}
                          </a>
                          <span className="text-subtle-foreground">·</span>
                          <a className="truncate hover:text-foreground hover:underline" href={`mailto:${row.email}`} title={row.email}>
                            {row.email}
                          </a>
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          )}
        </DataTableShell>
      </section>
    </div>
  );
}
