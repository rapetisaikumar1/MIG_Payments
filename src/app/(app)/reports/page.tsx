import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { VerificationBadge } from "@/components/verification-badge";
import { formatDisplayDate } from "@/lib/dates";
import { filtersFromSearch, filtersToQuery } from "@/lib/report-filters";
import { runReport } from "@/lib/queries";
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
  const raw = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") params.set(key, value);
  }
  const filters = filtersFromSearch(params);
  const report = await runReport(filters);
  const query = filtersToQuery(filters);
  const currencies = filters.currency ? [filters.currency] : (["USD", "CAD"] as const);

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
          <a href={`/api/reports/export?${query}`} className={cn(buttonVariants({ variant: "outline", className: "h-10" }))}>
            Export CSV
          </a>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {VIEWS.map((view) => (
          <Link
            key={view.id}
            href={
              view.id === "received"
                ? "/reports?view=received"
                : view.id === "missed"
                  ? "/reports?view=missed"
                  : view.id === "closed"
                    ? "/reports?view=closed&basis=due"
                    : "/reports?view=all&basis=due"
            }
            className={cn(
              buttonVariants({
                variant: filters.view === view.id ? "default" : "outline",
                className: "h-9",
              }),
            )}
          >
            {view.label}
          </Link>
        ))}
      </div>
      <form className="mb-4 grid gap-2 rounded-2xl bg-card p-4 ring-1 ring-foreground/10 md:grid-cols-6" action="/reports">
        <input type="hidden" name="view" value={filters.view} />
        <label className="grid gap-1 text-xs text-muted-foreground">
          From
          <Input type="date" name="from" defaultValue={filters.from ?? ""} />
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          To
          <Input type="date" name="to" defaultValue={filters.to ?? ""} />
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Date field
          <select name="basis" defaultValue={filters.basis} className="h-10 rounded-lg border border-input bg-white px-2 text-sm text-foreground">
            <option value="received">Date received</option>
            <option value="due">Due date</option>
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Status
          <select name="status" defaultValue={filters.status ?? ""} className="h-10 rounded-lg border border-input bg-white px-2 text-sm text-foreground">
            <option value="">Any</option>
            <option value="PAID">Paid</option>
            <option value="PARTIAL">Partial</option>
            <option value="MISSED">Missed</option>
            <option value="PENDING">Pending</option>
            <option value="WAIVED">Waived/Closed</option>
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Currency
          <select name="currency" defaultValue={filters.currency ?? ""} className="h-10 rounded-lg border border-input bg-white px-2 text-sm text-foreground">
            <option value="">USD and CAD</option>
            <option value="USD">USD</option>
            <option value="CAD">CAD</option>
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Consultant
          <Input name="q" defaultValue={filters.q ?? ""} placeholder="Name, phone, email" />
        </label>
        <div className="md:col-span-6">
          <button className={cn(buttonVariants({ className: "h-10" }))} type="submit">
            Apply filters
          </button>
        </div>
      </form>
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        {currencies.map((currency) => {
          const bucket = report.totals[currency];
          return (
            <article key={currency} className="rounded-2xl bg-card px-4 py-4 ring-1 ring-foreground/10">
              <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">{currency} only</p>
              <p className="mt-1 font-display text-3xl">
                <Money cents={bucket.receivedCents} currency={currency} />
              </p>
              <p className="text-sm text-muted-foreground">
                received · due <Money cents={bucket.dueCents} currency={currency} /> · outstanding{" "}
                <Money cents={bucket.outstandingCents} currency={currency} /> · {bucket.count} rows
              </p>
              <p className="mt-1 text-sm">
                Confirmed <Money cents={bucket.confirmedCents} currency={currency} />
                <span className="text-muted-foreground"> · </span>
                Unverified <Money cents={bucket.unverifiedCents} currency={currency} />
                <span className="text-muted-foreground"> · </span>
                Written off <Money cents={bucket.writtenOffCents} currency={currency} />
              </p>
            </article>
          );
        })}
      </div>
      {report.rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
          <p className="font-display text-2xl">Nothing in this filter</p>
          <p className="mt-2 text-sm text-muted-foreground">Widen the dates, or switch between received and missed.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10">
          <table className="w-full text-sm">
            <thead className="bg-muted/70 text-left text-xs tracking-wide text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Consultant</th>
                <th className="px-3 py-3 font-medium">Plan</th>
                <th className="px-3 py-3 font-medium">Due</th>
                <th className="px-3 py-3 font-medium">Due amount</th>
                <th className="px-3 py-3 font-medium">Received</th>
                <th className="px-3 py-3 font-medium">Received on</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Verification</th>
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row) => (
                <tr key={row.instalmentId} className="border-t border-border">
                  <td className="px-4 py-3">
                    <Link href={`/consultants/${row.consultantId}`} className="font-medium hover:underline">
                      {row.consultantName}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {row.phone} · {row.email}
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    {row.planLabel}
                    <span className="block text-xs text-muted-foreground">#{row.sequence}</span>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">{formatDisplayDate(row.dueDate)}</td>
                  <td className="px-3 py-3">
                    <Money cents={row.amountDueCents} currency={row.currency} />
                  </td>
                  <td className="px-3 py-3">
                    <Money cents={row.amountReceivedCents} currency={row.currency} />
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    {row.dateReceived ? formatDisplayDate(row.dateReceived) : "—"}
                    {row.method ? <span className="block text-xs text-muted-foreground">{row.method}</span> : null}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={row.status} />
                  </td>
                  <td className="px-4 py-3">
                    <VerificationBadge
                      status={row.verificationStatus}
                      verifier={row.verifiedByName}
                      verifiedAt={row.verifiedAt}
                      reason={row.rejectionReason}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
