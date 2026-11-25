import Link from "next/link";
import type { Currency } from "@prisma/client";
import { redirect } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { ProofGallery } from "@/components/proof-picker";
import { StatusBadge } from "@/components/status-badge";
import { VerificationActions } from "@/components/verification-actions";
import { VerificationBadge } from "@/components/verification-badge";
import { formatDisplayDate } from "@/lib/dates";
import { listVerificationQueue } from "@/lib/queries";
import { allowManagerSelfVerification, can } from "@/lib/permissions";
import { getSession } from "@/lib/session";
import { cn } from "cn";

export const metadata = { title: "Pending verification" };

export default async function VerificationPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; currency?: string; q?: string }>;
}) {
  const user = await getSession();
  if (!user || !can(user.role, "payment:verify")) redirect("/");
  const params = await searchParams;
  const currency = params.currency === "USD" || params.currency === "CAD" ? (params.currency as Currency) : "";
  const status = params.status || "PENDING";
  const queue = await listVerificationQueue({ status, currency, q: params.q });
  const selfCheck = !allowManagerSelfVerification();

  return (
    <div>
      <PageHeader
        eyebrow="Review"
        title="Pending verification"
        description="Every receipt starts here. Confirm it after you have looked at the amount and the screenshot, or reject it with a reason."
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Count label="Waiting" value={queue.counts.PENDING} />
        <Count label="Confirmed" value={queue.counts.CONFIRMED} />
        <Count label="Rejected" value={queue.counts.REJECTED} />
      </div>
      {selfCheck ? (
        <p className="mb-4 rounded-xl bg-card px-4 py-3 text-sm text-muted-foreground ring-1 ring-foreground/10">
          A manager cannot confirm a payment they recorded themselves. An admin can. Turn on{" "}
          <span className="font-medium text-foreground">ALLOW_MANAGER_SELF_VERIFICATION</span> only if managers should be allowed to confirm their own receipts.
        </p>
      ) : (
        <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950 ring-1 ring-amber-200">
          Self-confirmation is on. Managers can confirm payments they recorded. Admins always can.
        </p>
      )}
      <form className="mb-4 flex flex-col gap-2 sm:flex-row" action="/verification">
        <select name="status" defaultValue={status} className="h-10 rounded-lg border border-input bg-white px-2.5 text-sm">
          <option value="PENDING">Pending verification</option>
          <option value="CONFIRMED">Confirmed</option>
          <option value="REJECTED">Rejected</option>
          <option value="ALL">All reviewed states</option>
        </select>
        <select name="currency" defaultValue={currency} className="h-10 rounded-lg border border-input bg-white px-2.5 text-sm">
          <option value="">USD and CAD</option>
          <option value="USD">USD</option>
          <option value="CAD">CAD</option>
        </select>
        <Input name="q" defaultValue={params.q ?? ""} placeholder="Search consultant" className="sm:max-w-xs" />
        <button className={cn(buttonVariants({ variant: "secondary", className: "h-10" }))} type="submit">
          Filter
        </button>
      </form>
      {queue.rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
          <p className="font-display text-2xl">Nothing in this queue</p>
          <p className="mt-2 text-sm text-muted-foreground">Recorded payments show up here until a manager or admin confirms them.</p>
        </div>
      ) : (
        <div className="grid gap-3">
          {queue.rows.map((row) => {
            const own = row.recordedById === user.id;
            const canConfirm = user.role === "ADMIN" || !own || !selfCheck;
            return (
              <article key={row.instalmentId} className="grid gap-3 rounded-2xl bg-card p-4 ring-1 ring-foreground/10 lg:grid-cols-[1.4fr_0.8fr_auto]">
                <div>
                  <Link href={`/consultants/${row.consultantId}`} className="font-medium hover:underline">
                    {row.consultantName}
                  </Link>
                  <p className="text-sm text-muted-foreground">
                    {row.planLabel} · instalment {row.sequence} · due {formatDisplayDate(row.dueDate)}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {row.phone} · {row.email}
                  </p>
                  <p className="mt-2 text-sm">
                    Received <Money cents={row.amountReceivedCents} currency={row.currency} />
                    {row.dateReceived ? ` on ${formatDisplayDate(row.dateReceived)}` : ""}
                    {row.method ? ` · ${row.method}` : ""}
                    {row.reference ? ` · ${row.reference}` : ""}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <StatusBadge status={row.status} />
                    <VerificationBadge
                      status={row.verificationStatus}
                      verifier={row.verifiedByName}
                      verifiedAt={row.verifiedAt}
                      reason={row.rejectionReason}
                    />
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">Recorded by {row.recordedByName || "unknown"}</p>
                </div>
                <div>
                  <p className="mb-1 text-xs tracking-wide text-muted-foreground uppercase">Screenshot</p>
                  <ProofGallery proofs={row.proofs} />
                </div>
                {row.verificationStatus === "PENDING" || row.verificationStatus === "REJECTED" ? (
                  <VerificationActions
                    instalmentId={row.instalmentId}
                    canConfirm={canConfirm}
                    blockedReason={
                      canConfirm
                        ? null
                        : "You recorded this payment. Another manager, or an admin, needs to confirm it."
                    }
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">Already confirmed.</p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <article className="rounded-2xl bg-card px-4 py-3 ring-1 ring-foreground/10">
      <p className="text-xs tracking-wide text-muted-foreground uppercase">{label}</p>
      <p className="font-display text-3xl">{value}</p>
    </article>
  );
}
