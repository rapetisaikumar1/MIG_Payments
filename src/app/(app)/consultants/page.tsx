import Link from "next/link";
import type { Currency } from "@prisma/client";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { listConsultants } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { getSession } from "@/lib/session";
import { cn } from "cn";

export const metadata = { title: "Consultants" };

export default async function ConsultantsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; currency?: string; archived?: string }>;
}) {
  const params = await searchParams;
  const currency = params.currency === "USD" || params.currency === "CAD" ? (params.currency as Currency) : "";
  const user = await getSession();
  const canCreate = user ? can(user.role, "consultant:create") : false;
  const consultants = await listConsultants({
    q: params.q,
    currency,
    archived: params.archived === "1",
  });

  return (
    <div>
      <PageHeader
        eyebrow="Profiles"
        title="Consultants"
        description="People placed into full-time roles who repay MiG on a monthly plan."
        actions={
          canCreate ? (
            <Link href="/consultants/new" className={cn(buttonVariants({ className: "h-10" }))}>
              New consultant
            </Link>
          ) : null
        }
      />
      <form className="mb-4 flex flex-col gap-2 sm:flex-row" action="/consultants">
        <Input name="q" defaultValue={params.q ?? ""} placeholder="Search name, email, or phone" className="sm:max-w-sm" />
        <select
          name="currency"
          defaultValue={currency}
          className="h-10 rounded-lg border border-input bg-white px-2.5 text-sm"
        >
          <option value="">USD and CAD</option>
          <option value="USD">USD only</option>
          <option value="CAD">CAD only</option>
        </select>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" name="archived" value="1" defaultChecked={params.archived === "1"} />
          Include archived
        </label>
        <button className={cn(buttonVariants({ variant: "secondary", className: "h-10" }))} type="submit">
          Filter
        </button>
      </form>
      {consultants.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
          <p className="font-display text-2xl">No consultants match</p>
          <p className="mt-2 text-sm text-muted-foreground">
            {canCreate ? "Create a profile when a candidate accepts a full-time offer." : "Try a different search."}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10">
          <table className="w-full text-sm">
            <thead className="bg-muted/70 text-left text-xs tracking-wide text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Consultant</th>
                <th className="px-3 py-3 font-medium">Currency</th>
                <th className="px-3 py-3 font-medium">Contracted</th>
                <th className="px-3 py-3 font-medium">Outstanding</th>
                <th className="px-4 py-3 font-medium">Overdue</th>
              </tr>
            </thead>
            <tbody>
              {consultants.map((consultant) => (
                <tr key={consultant.id} className="border-t border-border">
                  <td className="px-4 py-3">
                    <Link href={`/consultants/${consultant.id}`} className="font-medium hover:underline">
                      {consultant.name}
                    </Link>
                    {consultant.archived ? <span className="ml-2 text-xs text-muted-foreground">Archived</span> : null}
                    <p className="text-xs text-muted-foreground">
                      {consultant.phone} · {consultant.email}
                    </p>
                  </td>
                  <td className="px-3 py-3">{consultant.currency}</td>
                  <td className="px-3 py-3">
                    <Money cents={consultant.contractedCents} currency={consultant.currency} />
                  </td>
                  <td className="px-3 py-3">
                    <Money cents={consultant.outstandingCents} currency={consultant.currency} />
                  </td>
                  <td className="px-4 py-3">{consultant.missedCount || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
