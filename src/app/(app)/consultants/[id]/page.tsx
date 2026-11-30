import Link from "next/link";
import { notFound } from "next/navigation";
import { ArchiveConsultant } from "@/components/archive-consultant";
import { ClosePlanDialog, ReopenPlanDialog } from "@/components/close-plan-dialog";
import type { PlanStatus } from "@prisma/client";
import { AlertTriangle, CalendarPlus, CircleDollarSign, FileSignature, Mail, Pencil, Phone, Plus, Wallet } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { DataTableShell } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { Money } from "@/components/money";
import { PageHeader, SectionHeader } from "@/components/page-header";
import { StatCard, StatGrid } from "@/components/stat-card";
import { PaymentDialog } from "@/components/payment-dialog";
import { ProofGallery } from "@/components/proof-picker";
import { StatusBadge } from "@/components/status-badge";
import { VerificationBadge } from "@/components/verification-badge";
import { formatDisplayDate, todayISO } from "@/lib/dates";
import { CLOSURE_REASON_LABELS, planStatusLabel } from "@/lib/closure";
import { getConsultant } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { getSession, requirePagePermission } from "@/lib/session";
import { cn } from "cn";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  // Metadata renders even when the page redirects, so it needs its own permission check.
  const actor = await getSession();
  if (!actor || actor.mustChangePassword || !can(actor, "consultant:view")) return { title: "Consultant" };
  const { id } = await params;
  const consultant = await getConsultant(id);
  return { title: consultant?.name ?? "Consultant" };
}

export default async function ConsultantPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("consultant:view");
  const { id } = await params;
  const consultant = await getConsultant(id);
  if (!consultant) notFound();
  const canEdit = user ? can(user, "consultant:edit") : false;
  const canPlan = user ? can(user, "plan:create") : false;
  const canRecord = user ? can(user, "payment:record") : false;
  const canArchive = user ? can(user, "consultant:archive") : false;
  const canEditPlan = user ? can(user, "plan:edit") : false;
  const canClose = user ? can(user, "plan:close") : false;
  const canReopen = user ? can(user, "plan:reopen") : false;
  const today = todayISO();

  const overdueCount = consultant.plans
    .filter((plan) => plan.status !== "CANCELLED" && plan.status !== "CLOSED_EARLY")
    .reduce((sum, plan) => sum + plan.instalments.filter((row) => row.status === "MISSED").length, 0);

  return (
    <div>
      <PageHeader
        eyebrow={
          <Breadcrumbs
            items={[
              { label: "Consultants", href: "/consultants" },
              { label: consultant.name },
            ]}
          />
        }
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span>{consultant.name}</span>
            <Badge variant="outline" className="tabular">
              {consultant.currency}
            </Badge>
            {consultant.archived ? (
              <Badge variant="neutral" dot>
                Archived consultant
              </Badge>
            ) : null}
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <Phone aria-hidden className="size-3.5 text-subtle-foreground" />
              <span className="sr-only">Phone:</span>
              {consultant.phone}
            </span>
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <Mail aria-hidden className="size-3.5 shrink-0 text-subtle-foreground" />
              <span className="sr-only">Email:</span>
              <span className="break-all">{consultant.email}</span>
            </span>
          </span>
        }
        actions={
          <>
            {canArchive ? (
              <ArchiveConsultant id={consultant.id} name={consultant.name} archived={consultant.archived} />
            ) : null}
            {canEdit ? (
              <Link href={`/consultants/${consultant.id}/edit`} className={cn(buttonVariants({ variant: "outline" }))}>
                <Pencil />
                Edit profile
              </Link>
            ) : null}
            {canPlan && !consultant.archived ? (
              <Link href={`/consultants/${consultant.id}/plans/new`} className={cn(buttonVariants())}>
                <Plus />
                New payment plan
              </Link>
            ) : null}
          </>
        }
      />

      <StatGrid>
        <StatCard
          label="Contracted"
          icon={FileSignature}
          value={<Money cents={consultant.contractedCents} currency={consultant.currency} />}
        />
        <StatCard
          label="Received"
          icon={Wallet}
          tone="success"
          value={<Money cents={consultant.receivedCents} currency={consultant.currency} />}
        />
        <StatCard
          label="Outstanding"
          icon={CircleDollarSign}
          tone="info"
          value={<Money cents={consultant.outstandingCents} currency={consultant.currency} />}
        />
        <StatCard
          label="Overdue instalments"
          icon={AlertTriangle}
          tone={overdueCount ? "danger" : "default"}
          value={overdueCount}
          hint={overdueCount ? "Past due and not fully paid" : "Nothing overdue"}
        />
      </StatGrid>

      {consultant.notes ? (
        <div className="mt-4 rounded-lg border border-border bg-card px-4 py-3 shadow-xs">
          <p className="text-xs font-medium text-muted-foreground">Notes</p>
          <p className="mt-1 max-w-3xl text-sm whitespace-pre-line text-foreground">{consultant.notes}</p>
        </div>
      ) : null}

      <section className="mt-8">
        <SectionHeader
          title="Payment plans"
          description={
            consultant.plans.length
              ? `${consultant.plans.length} ${consultant.plans.length === 1 ? "plan" : "plans"} · newest first`
              : undefined
          }
        />
        {consultant.plans.length === 0 ? (
          <EmptyState
            icon={CalendarPlus}
            title="No payment plan yet"
            description={`Create one when ${consultant.name.split(" ")[0]} starts the full-time role. Split the total across monthly instalments.`}
            action={
              canPlan && !consultant.archived ? (
                <Link href={`/consultants/${consultant.id}/plans/new`} className={cn(buttonVariants())}>
                  <Plus />
                  New payment plan
                </Link>
              ) : null
            }
          />
        ) : (
          <div className="grid gap-6">
            {consultant.plans.map((plan) => {
              const closed = plan.status === "CLOSED_EARLY";
              const nextDue =
                plan.status === "ACTIVE"
                  ? plan.instalments.find((row) => row.status !== "PAID" && row.status !== "WAIVED")
                  : undefined;
              return (
                <DataTableShell
                  key={plan.id}
                  title={
                    <span className="flex flex-wrap items-center gap-2">
                      {plan.label}
                      <PlanStatusBadge status={plan.status} />
                    </span>
                  }
                  description={`First due ${formatDisplayDate(plan.firstPaymentDate)} · ${plan.instalments.length} instalments`}
                  actions={
                    <>
                      {canEditPlan && plan.status !== "CLOSED_EARLY" ? (
                        <Link
                          href={`/consultants/${consultant.id}/plans/${plan.id}`}
                          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                        >
                          <Pencil />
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
                    </>
                  }
                  toolbar={
                    <div className="grid gap-3">
                      {closed && plan.closureReason ? (
                        <Alert>
                          <AlertTriangle />
                          <AlertTitle>{CLOSURE_REASON_LABELS[plan.closureReason]}</AlertTitle>
                          <AlertDescription>
                            {[
                              plan.closureDate ? formatDisplayDate(plan.closureDate) : null,
                              plan.closedByName ? `closed by ${plan.closedByName}` : null,
                              plan.closureNotes,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </AlertDescription>
                        </Alert>
                      ) : null}
                      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                        <PlanFigure label="Total">
                          <Money cents={plan.totalAmountCents} currency={plan.currency} />
                        </PlanFigure>
                        <PlanFigure label="Received">
                          <Money cents={plan.receivedCents} currency={plan.currency} />
                        </PlanFigure>
                        <PlanFigure label={closed ? "Written off" : "Outstanding"} tone={closed ? "muted" : undefined}>
                          <Money cents={closed ? plan.writtenOffCents : plan.outstandingCents} currency={plan.currency} />
                        </PlanFigure>
                        <PlanFigure label="Next due" tone={nextDue?.status === "MISSED" ? "danger" : undefined}>
                          {nextDue ? (
                            <span className="flex flex-col">
                              <span>{formatDisplayDate(nextDue.dueDate)}</span>
                              <span className="text-xs font-normal text-muted-foreground">
                                <Money cents={nextDue.outstandingCents} currency={plan.currency} /> left
                              </span>
                            </span>
                          ) : (
                            <span className="text-subtle-foreground">—</span>
                          )}
                        </PlanFigure>
                      </dl>
                    </div>
                  }
                  footer={plan.notes ? <p className="whitespace-pre-line">{plan.notes}</p> : undefined}
                >
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10">#</TableHead>
                        <TableHead>Due</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                        <TableHead className="text-right">Received</TableHead>
                        <TableHead>Date received</TableHead>
                        <TableHead>Method</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Verification</TableHead>
                        <TableHead>Proof</TableHead>
                        {canRecord ? (
                          <TableHead className="text-right">
                            <span className="sr-only">Actions</span>
                          </TableHead>
                        ) : null}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {plan.instalments.map((instalment) => (
                        <TableRow
                          key={instalment.id}
                          className={cn(instalment.status === "MISSED" && "bg-danger-soft/40 hover:bg-danger-soft/60")}
                        >
                          <TableCell className="tabular text-muted-foreground">{instalment.sequence}</TableCell>
                          <TableCell className="tabular">{formatDisplayDate(instalment.dueDate)}</TableCell>
                          <TableCell className="text-right">
                            <Money cents={instalment.amountDueCents} currency={plan.currency} />
                          </TableCell>
                          <TableCell className="text-right">
                            <Money
                              cents={instalment.amountReceivedCents}
                              currency={plan.currency}
                              className={cn(!instalment.amountReceivedCents && "text-subtle-foreground")}
                            />
                          </TableCell>
                          <TableCell className="tabular">
                            {instalment.dateReceived ? (
                              formatDisplayDate(instalment.dateReceived)
                            ) : (
                              <span className="text-subtle-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell>
                            {instalment.method ?? <span className="text-subtle-foreground">—</span>}
                            {instalment.reference ? (
                              <span className="block max-w-40 truncate text-xs text-muted-foreground" title={instalment.reference}>
                                {instalment.reference}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={instalment.status} />
                          </TableCell>
                          <TableCell>
                            {instalment.verificationStatus === "NONE" ? (
                              <span className="text-subtle-foreground">—</span>
                            ) : (
                              <VerificationBadge
                                status={instalment.verificationStatus}
                                verifier={instalment.verifiedByName}
                                verifiedAt={instalment.verifiedAt}
                                reason={instalment.rejectionReason}
                              />
                            )}
                          </TableCell>
                          <TableCell>
                            <ProofGallery proofs={instalment.proofs} />
                          </TableCell>
                          {canRecord ? (
                            <TableCell className="text-right">
                              {plan.status === "CANCELLED" || plan.status === "CLOSED_EARLY" || instalment.status === "WAIVED" ? null : (
                                <PaymentDialog
                                  currency={plan.currency}
                                  consultantName={consultant.name}
                                  today={today}
                                  instalment={instalment}
                                />
                              )}
                            </TableCell>
                          ) : null}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </DataTableShell>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

const planStatusVariant: Record<PlanStatus, "primary" | "success" | "neutral" | "warning"> = {
  ACTIVE: "primary",
  COMPLETED: "success",
  CANCELLED: "neutral",
  CLOSED_EARLY: "warning",
};

function PlanStatusBadge({ status }: { status: PlanStatus }) {
  return (
    <Badge variant={planStatusVariant[status]} dot>
      {planStatusLabel(status)}
    </Badge>
  );
}

function PlanFigure({
  label,
  tone,
  children,
}: {
  label: string;
  tone?: "muted" | "danger";
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "mt-0.5 tabular text-[15px] font-semibold text-foreground",
          tone === "muted" && "text-muted-foreground",
          tone === "danger" && "text-danger",
        )}
      >
        {children}
      </dd>
    </div>
  );
}
