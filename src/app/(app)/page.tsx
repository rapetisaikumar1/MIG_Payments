import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { appTimeZone, formatDisplayDate, formatMonthLabel, todayISO } from "@/lib/dates";
import { getOverview } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { getSession } from "@/lib/session";
import { cn } from "cn";

export const metadata = { title: "Overview" };

function greeting(name: string) {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: appTimeZone(),
      hour: "numeric",
      hourCycle: "h23",
    }).format(new Date()),
  );
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  return `${hello}, ${name.split(" ")[0]}`;
}

export default async function OverviewPage() {
  const user = await getSession();
  const overview = await getOverview();
  const monthLabel = formatMonthLabel(overview.month);

  return (
    <div>
      <PageHeader
        eyebrow={formatDisplayDate(overview.today)}
        title={user ? greeting(user.name) : "Overview"}
        description={`Instalments due in ${monthLabel}, money received this month, and anything past due.`}
        actions={
          <Link href="/dashboard" className={cn(buttonVariants({ className: "h-10" }))}>
            Open this month
          </Link>
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Due this month" value={String(overview.dueCount)} hint={monthLabel} />
        <Stat
          label="Received · USD"
          valueNode={<Money cents={overview.receivedThisMonth.USD} currency="USD" />}
          hint="Date received this month"
        />
        <Stat
          label="Received · CAD"
          valueNode={<Money cents={overview.receivedThisMonth.CAD} currency="CAD" />}
          hint="Kept separate from USD"
        />
        <Stat label="Overdue instalments" value={String(overview.missedCount)} hint="Past due and not fully paid" tone={overview.missedCount ? "alert" : "ok"} />
      </div>

      {user && can(user.role, "payment:verify") && overview.pendingVerification > 0 ? (
        <p className="mb-6 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950 ring-1 ring-amber-200">
          {overview.pendingVerification} payment{overview.pendingVerification === 1 ? "" : "s"} waiting for verification.{" "}
          <Link href="/verification" className="font-medium underline">
            Open the queue
          </Link>
        </p>
      ) : null}
      <section className="mt-8">
        <div className="mb-3 flex items-end justify-between gap-3">
          <h2 className="font-display text-2xl">Needs attention</h2>
          <Link href="/reports?view=missed" className="text-sm text-primary hover:underline">
            Full missed report
          </Link>
        </div>
        {overview.missed.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-10 text-sm text-muted-foreground">
            No overdue instalments. Everything due before today is paid in full.
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10">
            <table className="w-full text-sm">
              <thead className="bg-muted/70 text-left text-xs tracking-wide text-muted-foreground uppercase">
                <tr>
                  <th className="px-4 py-3 font-medium">Consultant</th>
                  <th className="px-3 py-3 font-medium">Due</th>
                  <th className="px-3 py-3 font-medium">Outstanding</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Contact</th>
                </tr>
              </thead>
              <tbody>
                {overview.missed.map((row) => (
                  <tr key={row.instalmentId} className="border-t border-border">
                    <td className="px-4 py-3">
                      <Link href={`/consultants/${row.consultantId}`} className="font-medium hover:underline">
                        {row.consultantName}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {row.planLabel} · #{row.sequence}
                      </p>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">{formatDisplayDate(row.dueDate)}</td>
                    <td className="px-3 py-3">
                      <Money cents={row.outstandingCents} currency={row.currency} />
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      <a className="hover:underline" href={`tel:${row.phone}`}>
                        {row.phone}
                      </a>
                      <br />
                      <a className="hover:underline" href={`mailto:${row.email}`}>
                        {row.email}
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Stat({
  label,
  value,
  valueNode,
  hint,
  tone = "neutral",
}: {
  label: string;
  value?: string;
  valueNode?: React.ReactNode;
  hint: string;
  tone?: "neutral" | "alert" | "ok";
}) {
  return (
    <article className="rounded-2xl bg-card px-4 py-4 ring-1 ring-foreground/10">
      <p className="text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">{label}</p>
      <p className={tone === "alert" ? "mt-2 font-display text-3xl text-rose-800" : "mt-2 font-display text-3xl"}>
        {valueNode ?? value}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </article>
  );
}
