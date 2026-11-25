import { redirect } from "next/navigation";
import { Input } from "@/components/ui/input";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { formatTimestamp } from "@/lib/dates";
import { listAudit } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { getSession } from "@/lib/session";
import { cn } from "cn";

export const metadata = { title: "Audit log" };

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const user = await getSession();
  if (!user || !can(user.role, "audit:view")) redirect("/");
  const params = await searchParams;
  const entries = await listAudit(params.q);
  return (
    <div>
      <PageHeader
        eyebrow="History"
        title="Audit log"
        description="Who changed a payment, plan, or account, and when."
      />
      <form className="mb-4 flex gap-2" action="/audit">
        <Input name="q" defaultValue={params.q ?? ""} placeholder="Search summary, person, or record type" className="max-w-md" />
        <button className={cn(buttonVariants({ variant: "secondary", className: "h-10" }))} type="submit">
          Search
        </button>
      </form>
      {entries.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-card px-6 py-10 text-sm text-muted-foreground">
          No matching activity yet.
        </p>
      ) : (
        <ol className="grid gap-2">
          {entries.map((entry) => (
            <li key={entry.id} className="rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/10">
              <p className="text-sm">{entry.summary}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {entry.actorName || "System"} · {entry.actorEmail || "no email"} · {formatTimestamp(entry.createdAt)} · {entry.action} {entry.entityType}
              </p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
