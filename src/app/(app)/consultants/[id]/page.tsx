import Link from "next/link";
import { notFound } from "next/navigation";
import { ArchiveConsultant } from "@/components/archive-consultant";
import { ClosePlanDialog, ReopenPlanDialog } from "@/components/close-plan-dialog";
import { buttonVariants } from "@/components/ui/button";
import { Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { PaymentDialog } from "@/components/payment-dialog";
import { ProofGallery } from "@/components/proof-picker";
import { StatusBadge } from "@/components/status-badge";
import { VerificationBadge } from "@/components/verification-badge";
import { formatDisplayDate, todayISO } from "@/lib/dates";
import { CLOSURE_REASON_LABELS, planStatusLabel } from "@/lib/closure";
import { getConsultant } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { getSession } from "@/lib/session";
import { cn } from "cn";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const consultant = await getConsultant(id);
  return { title: consultant?.name ?? "Consultant" };
}

export default async function ConsultantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const consultant = await getConsultant(id);
  if (!consultant) notFound();
  const user = await getSession();
  const canEdit = user ? can(user.role, "consultant:edit") : false;
  const canPlan = user ? can(user.role, "plan:create") : false;
  const canRecord = user ? can(user.role, "payment:record") : false;
  const canArchive = user ? can(user.role, "consultant:archive") : false;
  const canEditPlan = user ? can(user.role, "plan:edit") : false;
  const canClose = user ? can(user.role, "plan:close") : false;
  const canReopen = user ? can(user.role, "plan:reopen") : false;
  const today = todayISO();

  return (
    <div>
      <PageHeader
        eyebrow={consultant.archived ? "Archived consultant" : consultant.currency}
        title={consultant.name}
        description={`${consultant.phone} · ${consultant.email}`}
        actions={
          <>
            {canEdit ? (
              <Link href={`/consultants/${consultant.id}/edit`} className={cn(buttonVariants({ variant: "outline", className: "h-10" }))}>
                Edit profile
              </Link>
            ) : null}
            {canPlan && !consultant.archived ? (
              <Link href={`/consultants/${consultant.id}/plans/new`} className={cn(buttonVariants({ className: "h-10" }))}>
                New payment plan
              </Link>
            ) : null}
            {canArchive ? (
              <ArchiveConsultant id={consultant.id} name={consultant.name} archived={consultant.archived} />
            ) : null}
          </>
        }
      />
      <div className="mb-6 flex flex-wrap gap-6 text-sm">
        <p>
          <span className="block text-xs tracking-wide text-muted-foreground uppercase">Contracted</span>
          <Money className="font-display text-2xl" cents={consultant.contractedCents} currency={consultant.currency} />
        </p>
        <p>
          <span className="block text-xs tracking-wide text-muted-foreground uppercase">Received</span>
          <Money className="font-display text-2xl" cents={consultant.receivedCents} currency={consultant.currency} />
        </p>
        <p>
          <span className="block text-xs tracking-wide text-muted-foreground uppercase">Outstanding</span>
          <Money className="font-display text-2xl" cents={consultant.outstandingCents} currency={consultant.currency} />
        </p>
      </div>
      {consultant.notes ? <p className="mb-6 max-w-2xl text-sm text-muted-foreground">{consultant.notes}</p> : null}

      {consultant.plans.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-12">
          <p className="font-display text-2xl">No payment plan yet</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Create one when {consultant.name.split(" ")[0]} starts the full-time role. Split the total across monthly instalments.
          </p>
        </div>
      ) : (
        <div className="grid gap-6">
          {consultant.plans.map((plan) => (
            <section key={plan.id} className="overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
                <div>
                  <h2 className="font-display text-2xl">{plan.label}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {planStatusLabel(plan.status)} · first due {formatDisplayDate(plan.firstPaymentDate)} · {plan.instalments.length} instalments
                  </p>
                  {plan.status === "CLOSED_EARLY" && plan.closureReason ? (
                    <p className="mt-2 max-w-xl text-sm">
                      {CLOSURE_REASON_LABELS[plan.closureReason]}
                      {plan.closureDate ? ` · ${formatDisplayDate(plan.closureDate)}` : ""}
                      {plan.closedByName ? ` · closed by ${plan.closedByName}` : ""}
                      {plan.closureNotes ? ` · ${plan.closureNotes}` : ""}
                    </p>
                  ) : null}
                </div>
                <div className="text-right text-sm">
                  <p>
                    Total <Money cents={plan.totalAmountCents} currency={plan.currency} />
                  </p>
                  <p className="text-muted-foreground">
                    {plan.status === "CLOSED_EARLY" ? "Written off" : "Outstanding"}{" "}
                    <Money cents={plan.status === "CLOSED_EARLY" ? plan.writtenOffCents : plan.outstandingCents} currency={plan.currency} />
                  </p>
                  <div className="mt-2 flex flex-wrap justify-end gap-2">
                    {canEditPlan && plan.status !== "CLOSED_EARLY" ? (
                      <Link href={`/consultants/${consultant.id}/plans/${plan.id}`} className="text-primary hover:underline">
                        Edit schedule
                      </Link>
                    ) : null}
                    {canClose && plan.status === "ACTIVE" ? (
                      <ClosePlanDialog
                        planId={plan.id}
                        label={plan.label}
                        currency={plan.currency}
                        totalCents={plan.totalAmountCents}
                        confirmedCents={plan.confirmedCents}
                        writtenOffCents={plan.outstandingCents}
                        today={today}
                      />
                    ) : null}
                    {canReopen && plan.status === "CLOSED_EARLY" ? (
                      <ReopenPlanDialog planId={plan.id} label={plan.label} />
                    ) : null}
                  </div>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs tracking-wide text-muted-foreground uppercase">
                    <tr>
                      <th className="px-5 py-2 font-medium">#</th>
                      <th className="px-3 py-2 font-medium">Due</th>
                      <th className="px-3 py-2 font-medium">Amount</th>
                      <th className="px-3 py-2 font-medium">Received</th>
                      <th className="px-3 py-2 font-medium">Date received</th>
                      <th className="px-3 py-2 font-medium">Method</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Verification</th>
                      <th className="px-3 py-2 font-medium">Proof</th>
                      {canRecord ? <th className="px-5 py-2 font-medium"></th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {plan.instalments.map((instalment) => (
                      <tr key={instalment.id} className="border-t border-border">
                        <td className="px-5 py-2 tabular">{instalment.sequence}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{formatDisplayDate(instalment.dueDate)}</td>
                        <td className="px-3 py-2">
                          <Money cents={instalment.amountDueCents} currency={plan.currency} />
                        </td>
                        <td className="px-3 py-2">
                          <Money cents={instalment.amountReceivedCents} currency={plan.currency} />
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {instalment.dateReceived ? formatDisplayDate(instalment.dateReceived) : "—"}
                        </td>
                        <td className="px-3 py-2">
                          {instalment.method ?? "—"}
                          {instalment.reference ? <span className="block text-xs text-muted-foreground">{instalment.reference}</span> : null}
                        </td>
                        <td className="px-3 py-2">
                          <StatusBadge status={instalment.status} />
                        </td>
                        <td className="px-3 py-2">
                          <VerificationBadge
                            status={instalment.verificationStatus}
                            verifier={instalment.verifiedByName}
                            verifiedAt={instalment.verifiedAt}
                            reason={instalment.rejectionReason}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <ProofGallery proofs={instalment.proofs} />
                        </td>
                        {canRecord ? (
                          <td className="px-5 py-2">
                            {plan.status === "CANCELLED" || plan.status === "CLOSED_EARLY" || instalment.status === "WAIVED" ? null : (
                              <PaymentDialog
                                currency={plan.currency}
                                consultantName={consultant.name}
                                today={today}
                                instalment={instalment}
                              />
                            )}
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {plan.notes ? <p className="border-t border-border px-5 py-3 text-sm text-muted-foreground">{plan.notes}</p> : null}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
