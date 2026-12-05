import Link from "next/link";
import { notFound } from "next/navigation";
import { ArchiveConsultant } from "@/components/archive-consultant";
import { ClosePlanDialog, ReopenPlanDialog } from "@/components/close-plan-dialog";
import type { PlanStatus, VerificationStatus } from "@prisma/client";
import { AlertTriangle, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { EmptyState } from "@/components/empty-state";
import { Money } from "@/components/money";
import { PageHeader, SectionHeader } from "@/components/page-header";
import { StatCard, StatGrid } from "@/components/stat-card";
import { PaymentDialog } from "@/components/payment-dialog";
import { AttachButton } from "@/components/attachment-dialog";
import { ProofGallery } from "@/components/proof-picker";
import { ActualPaymentsList } from "@/components/actual-payments";
import { StatusBadge } from "@/components/status-badge";
import { VerificationBadge } from "@/components/verification-badge";
import { formatDisplayDate, formatTimestamp, todayISO } from "@/lib/dates";
import { CLOSURE_REASON_LABELS, planStatusLabel, writeOffCents } from "@/lib/closure";
import { formatMoney } from "@/lib/money";
import { groupActualAmount } from "@/lib/actual-payments-client";
import { getConsultant } from "@/lib/queries";
import { listActiveCurrencies } from "@/lib/services/currencies";
import { listActiveAccounts } from "@/lib/services/payment-methods";
import type { InstalmentView } from "@/lib/serialize";
import { can } from "@/lib/permissions";
import { getSession, loadEarly, requirePagePermission } from "@/lib/session";
import { cn } from "cn";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  // Metadata renders even when the page redirects, so it needs its own permission check.
  const { id } = await params;
  // Same cached load as the page below, started alongside the session check.
  const consultantLoad = loadEarly(getConsultant(id));
  const actor = await getSession();
  if (!actor || actor.mustChangePassword || !can(actor, "consultant:view")) return { title: "Consultant" };
  const consultant = await consultantLoad;
  return { title: consultant?.name ?? "Consultant" };
}

export default async function ConsultantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Loaded alongside the session check; used only once the check has passed.
  const pageLoad = loadEarly(Promise.all([getConsultant(id), listActiveAccounts(), listActiveCurrencies()]));
  const user = await requirePagePermission("consultant:view");
  const [consultant, accounts, currencies] = await pageLoad;
  if (!consultant) notFound();
  const methods = accounts.map((account) => account.name);
  // Account name → its currency: picking an account in an actual payment prefills an empty Currency.
  const accountCurrencies = Object.fromEntries(
    accounts.flatMap((account) => (account.currency ? [[account.name, account.currency]] : [])),
  );
  const canEdit = user ? can(user, "consultant:edit") : false;
  const canPlan = user ? can(user, "plan:create") : false;
  // An archived consultant's payments and schedules are read-only (the server refuses both),
  // so don't offer the buttons. Closing and reopening a plan stay available.
  const canRecord = user && !consultant.archived ? can(user, "payment:record") : false;
  const canArchive = user ? can(user, "consultant:archive") : false;
  const canEditPlan = user && !consultant.archived ? can(user, "plan:edit") : false;
  const canClose = user ? can(user, "plan:close") : false;
  const canReopen = user ? can(user, "plan:reopen") : false;
  const canRemoveAnyProof = user ? can(user, "payment:verify") : false;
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
          <>
            <span>{consultant.name}</span>
            <Badge variant="outline">{consultant.currency}</Badge>
            {consultant.archived ? <Badge variant="neutral">Archived consultant</Badge> : null}
          </>
        }
        actions={
          <>
            {canArchive ? (
              // Phones: kept out of the header so the primary action stays on the first row; it sits at the page end.
              <ArchiveConsultant id={consultant.id} name={consultant.name} archived={consultant.archived} className="max-sm:hidden" />
            ) : null}
            {canEdit ? (
              <Link href={`/consultants/${consultant.id}/edit`} className={cn(buttonVariants({ variant: "outline" }))}>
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
        <StatCard label="Contracted" value={<Money cents={consultant.contractedCents} currency={consultant.currency} />} />
        <StatCard label="Received" value={<Money cents={consultant.receivedCents} currency={consultant.currency} />} />
        <StatCard label="Outstanding" value={<Money cents={consultant.outstandingCents} currency={consultant.currency} />} />
        <StatCard
          label="Overdue instalments"
          tone={overdueCount ? "danger" : "default"}
          value={overdueCount}
          hint={overdueCount ? "Past due and not fully paid" : "Nothing overdue"}
        />
      </StatGrid>

      {consultant.notes ? (
        <dl className="mt-4 flex flex-col gap-0.5 text-[13px] leading-5 sm:flex-row sm:gap-3">
          <dt className="shrink-0 text-muted-foreground">Notes</dt>
          <dd className="max-w-3xl whitespace-pre-line text-foreground">{consultant.notes}</dd>
        </dl>
      ) : null}

      <section className="mt-8">
        <SectionHeader
          title={
            <>
              Payment plans
              {consultant.plans.length ? (
                <Badge variant="secondary" className="tabular">
                  {consultant.plans.length}
                </Badge>
              ) : null}
            </>
          }
        />
        {consultant.plans.length === 0 ? (
          <EmptyState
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
              // Same rule as the Update button: payments (and their files) can change on live, non-waived instalments.
              const canUpdate = (instalment: InstalmentView) =>
                canRecord && !(plan.status === "CANCELLED" || plan.status === "CLOSED_EARLY" || instalment.status === "WAIVED");
              const attachButton = (instalment: InstalmentView, iconOnly = false) => (
                <AttachButton
                  iconOnly={iconOnly}
                  instalmentId={instalment.id}
                  title={`Instalment ${instalment.sequence} · ${consultant.name}`}
                  description={`Due ${formatDisplayDate(instalment.dueDate)} · ${formatMoney(instalment.amountDueCents, plan.currency)}`}
                  existing={instalment.proofs}
                  currentUserId={user?.id ?? ""}
                  canRemoveAny={canRemoveAnyProof}
                />
              );
              const nextDue =
                plan.status === "ACTIVE"
                  ? plan.instalments.find((row) => row.status !== "PAID" && row.status !== "WAIVED")
                  : undefined;
              const actions = (
                <>
                  {canEditPlan && plan.status !== "CLOSED_EARLY" ? (
                    <Link
                      href={`/consultants/${consultant.id}/plans/${plan.id}`}
                      className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                    >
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
                      writtenOffCents={writeOffCents(plan.instalments)}
                      today={today}
                    />
                  ) : null}
                  {canReopen && plan.status === "CLOSED_EARLY" ? (
                    <ReopenPlanDialog planId={plan.id} label={plan.label} />
                  ) : null}
                </>
              );
              return (
                <section
                  key={plan.id}
                  aria-label={plan.label}
                  className="min-w-0 overflow-hidden rounded-lg border border-border bg-card"
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-2.5">
                    <div className="min-w-0">
                      <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-5 font-semibold text-foreground">
                        {plan.label}
                        <PlanStatusBadge status={plan.status} />
                      </h3>
                      <p className="text-xs leading-4 text-muted-foreground">
                        First due <span className="tabular">{formatDisplayDate(plan.firstPaymentDate)}</span>
                        <span aria-hidden className="mx-1 text-subtle-foreground">
                          ·
                        </span>
                        <span className="tabular">{plan.instalments.length}</span> instalments
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">{actions}</div>
                  </div>

                  {closed && plan.closureReason ? (
                    <div className="flex gap-2.5 border-b border-border bg-warning-soft/50 px-4 py-2.5 text-[13px] leading-5">
                      <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
                      <p className="min-w-0">
                        <span className="font-medium text-foreground">{CLOSURE_REASON_LABELS[plan.closureReason]}</span>
                        {[
                          plan.closureDate ? formatDisplayDate(plan.closureDate) : null,
                          plan.closedByName ? `closed by ${plan.closedByName}` : null,
                          plan.closureNotes,
                        ]
                          .filter(Boolean)
                          .map((part, index) => (
                            <span key={index} className="text-muted-foreground">
                              <span aria-hidden className="mx-1.5 text-subtle-foreground">
                                ·
                              </span>
                              {part}
                            </span>
                          ))}
                      </p>
                    </div>
                  ) : null}

                  <StatGrid size="sm" className="rounded-none border-0 border-b">
                    <StatCard label="Total" value={<Money cents={plan.totalAmountCents} currency={plan.currency} />} />
                    <StatCard label="Received" value={<Money cents={plan.receivedCents} currency={plan.currency} />} />
                    <StatCard
                      label={closed ? "Written off" : "Outstanding"}
                      value={
                        <Money
                          cents={closed ? plan.writtenOffCents : plan.outstandingCents}
                          currency={plan.currency}
                          className={cn(closed && "text-muted-foreground")}
                        />
                      }
                    />
                    <StatCard
                      label="Next due"
                      tone={nextDue?.status === "MISSED" ? "danger" : "default"}
                      value={
                        nextDue ? (
                          formatDisplayDate(nextDue.dueDate)
                        ) : (
                          <span className="text-subtle-foreground">—</span>
                        )
                      }
                      hint={
                        nextDue ? (
                          <>
                            <Money cents={nextDue.outstandingCents} currency={plan.currency} /> left
                          </>
                        ) : undefined
                      }
                    />
                  </StatGrid>

                  {/* Table only when the plan block is wide enough for all its columns (sidebar width varies);
                      narrower blocks get the stacked list instead of a sideways-scrolling table. 77rem: the
                      table's narrowest with long content (7-digit amounts, three entries, "Partially paid",
                      "Awaiting verification", four proofs) is ~1214px at 8px cell padding. Keep the
                      Account cell (w-28) and paddings tight; widening a column means raising this. */}
                  <div className="@container">
                  <ul className="divide-y divide-border @min-[77rem]:hidden">
                    {plan.instalments.map((instalment) => (
                      <li key={instalment.id} className="grid grid-cols-1 gap-1.5 px-4 py-3 text-[13px]">
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="min-w-0">
                            <span className="text-muted-foreground tabular">#{instalment.sequence}</span>{" "}
                            <span className="font-medium tabular">{formatDisplayDate(instalment.dueDate)}</span>
                          </p>
                          <Money cents={instalment.amountDueCents} currency={plan.currency} className="shrink-0 font-medium" />
                        </div>
                        <p className="text-xs break-words text-muted-foreground">
                          Received{" "}
                          <Money
                            cents={instalment.amountReceivedCents}
                            currency={plan.currency}
                            className={cn(instalment.amountReceivedCents ? "text-foreground" : null)}
                          />
                          {instalment.dateReceived ? <span className="tabular"> · {formatDisplayDate(instalment.dateReceived)}</span> : null}
                          {hasLeftToPay(instalment) ? (
                            <span className={cn(isLeftToPayLate(instalment) ? "font-medium text-danger" : "text-foreground")}>
                              {" · "}
                              <Money cents={instalment.outstandingCents} currency={plan.currency} /> left
                            </span>
                          ) : null}
                          {/* Entry accounts show on the "Paid as" line below; otherwise any legacy method (account). */}
                          {!instalment.actualPayments.some((entry) => entry.method) && instalment.method ? ` · ${instalment.method}` : null}
                          {instalment.reference ? ` · ${instalment.reference}` : null}
                        </p>
                        <ActualPaidAs entries={instalment.actualPayments} />
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={instalment.status} />
                          {instalment.verificationStatus !== "NONE" ? <VerificationBadge status={instalment.verificationStatus} /> : null}
                          <div className="ml-auto flex items-center gap-2">
                            {instalment.proofs.length ? <ProofGallery proofs={instalment.proofs} /> : null}
                            {canUpdate(instalment) ? (
                              <>
                                {attachButton(instalment)}
                                <PaymentDialog currency={plan.currency} consultantName={consultant.name} today={today} methods={methods} accountCurrencies={accountCurrencies} currencies={currencies} instalment={instalment} />
                              </>
                            ) : null}
                          </div>
                        </div>
                        {instalment.verificationStatus === "REJECTED" && instalment.rejectionReason ? (
                          <p className="text-xs text-danger">{instalment.rejectionReason}</p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                  <Table className="hidden @min-[77rem]:table [&_td]:px-2 [&_th]:px-2">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10 tabular">#</TableHead>
                        <TableHead>Due</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                        <TableHead className="text-right">Received</TableHead>
                        <TableHead>Date received</TableHead>
                        <TableHead>Account</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Verification</TableHead>
                        <TableHead>Proof</TableHead>
                        <TableHead className="text-right">Left to pay</TableHead>
                        {canRecord ? (
                          <TableHead className="text-right">
                            <span className="sr-only">Actions</span>
                          </TableHead>
                        ) : null}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {plan.instalments.map((instalment) => (
                        <TableRow key={instalment.id}>
                          <TableCell className="w-10 tabular text-muted-foreground">{instalment.sequence}</TableCell>
                          <TableCell className="tabular">{formatDisplayDate(instalment.dueDate)}</TableCell>
                          <TableCell className="text-right tabular">
                            <Money cents={instalment.amountDueCents} currency={plan.currency} />
                          </TableCell>
                          <TableCell className="text-right tabular">
                            <Money
                              cents={instalment.amountReceivedCents}
                              currency={plan.currency}
                              className={cn(!instalment.amountReceivedCents && "text-muted-foreground")}
                            />
                          </TableCell>
                          <TableCell className="tabular">
                            {instalment.dateReceived ? (
                              formatDisplayDate(instalment.dateReceived)
                            ) : (
                              <span className="text-subtle-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="py-1.5">
                            <AccountCell instalment={instalment} />
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={instalment.status} />
                          </TableCell>
                          <TableCell>
                            <VerificationCell
                              status={instalment.verificationStatus}
                              verifier={instalment.verifiedByName}
                              verifiedAt={instalment.verifiedAt}
                              reason={instalment.rejectionReason}
                            />
                          </TableCell>
                          <TableCell className="py-1.5">
                            {canUpdate(instalment) ? (
                              <div className="flex items-center gap-1">
                                {/* Icon only: the table has no width to spare (thumbnails already show what's attached).
                                    First in the cell, so the buttons line up from row to row whatever is attached. */}
                                {attachButton(instalment, true)}
                                {/* Smaller tiles (as on This month), at least two per line: next to the button, a cell
                                    squeezed by the table would otherwise stack them one per line. */}
                                {instalment.proofs.length ? (
                                  <div className="min-w-[3.75rem] [&_button]:size-7">
                                    <ProofGallery proofs={instalment.proofs} />
                                  </div>
                                ) : null}
                              </div>
                            ) : instalment.proofs.length ? (
                              // Read only: the same small tiles, at least two per line.
                              <div className="min-w-[3.75rem] [&_button]:size-7">
                                <ProofGallery proofs={instalment.proofs} />
                              </div>
                            ) : (
                              <span className="text-subtle-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular">
                            {hasLeftToPay(instalment) ? (
                              <Money
                                cents={instalment.outstandingCents}
                                currency={plan.currency}
                                className={cn(isLeftToPayLate(instalment) && "font-medium text-danger")}
                              />
                            ) : (
                              <span className="text-subtle-foreground">—</span>
                            )}
                          </TableCell>
                          {canRecord ? (
                            <TableCell className="text-right">
                              {plan.status === "CANCELLED" || plan.status === "CLOSED_EARLY" || instalment.status === "WAIVED" ? null : (
                                <PaymentDialog
                                  currency={plan.currency}
                                  consultantName={consultant.name}
                                  today={today}
                                  methods={methods}
                                  accountCurrencies={accountCurrencies}
                                  currencies={currencies}
                                  instalment={instalment}
                                />
                              )}
                            </TableCell>
                          ) : null}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  </div>

                  {plan.notes ? (
                    <div className="flex gap-4 border-t border-border px-4 py-2.5 text-xs leading-4">
                      <span className="shrink-0 text-muted-foreground">Notes</span>
                      <p className="min-w-0 whitespace-pre-line text-foreground">{plan.notes}</p>
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>
        )}
      </section>

      {canArchive ? (
        <div className="mt-8 flex justify-end border-t border-border pt-4 sm:hidden">
          <ArchiveConsultant id={consultant.id} name={consultant.name} archived={consultant.archived} />
        </div>
      ) : null}
    </div>
  );
}

// Active = in progress (green), Completed = resolved (quiet outline), Cancelled = gray, Closed early = amber.
const planStatusVariant: Record<PlanStatus, "success" | "outline" | "neutral" | "warning"> = {
  ACTIVE: "success",
  COMPLETED: "outline",
  CANCELLED: "neutral",
  CLOSED_EARLY: "warning",
};

function PlanStatusBadge({ status }: { status: PlanStatus }) {
  return (
    <Badge variant={planStatusVariant[status]}>{planStatusLabel(status)}</Badge>
  );
}

/**
 * Verification column: just the badge. Who verified and when lives in the tooltip and
 * for screen readers; only a rejection reason earns a visible second line.
 */
function VerificationCell({
  status,
  verifier,
  verifiedAt,
  reason,
}: {
  status: VerificationStatus;
  verifier: string | null;
  verifiedAt: string | null;
  reason: string | null;
}) {
  if (status === "NONE") return <span className="text-subtle-foreground">—</span>;
  const by = verifier && verifiedAt ? `${verifier} · ${formatTimestamp(new Date(verifiedAt))}` : null;
  return (
    <span className="inline-flex flex-col items-start gap-0.5" title={by ?? undefined}>
      <VerificationBadge status={status} />
      {by ? <span className="sr-only">{by}</span> : null}
      {status === "REJECTED" && reason ? (
        <span className="max-w-56 text-xs leading-4 whitespace-normal text-danger">
          {reason}
        </span>
      ) : null}
    </span>
  );
}

/**
 * The table's Account cell: the actual payment entries, one each ("INR 500,000.00" with its account muted
 * beneath, both cut short with the whole entry in the tooltip; three, or two and "+N more"), as on This month.
 * Without entries, any legacy instalment-level method (account), else "—". A legacy reference sits muted below.
 * Reference only: never summed or converted.
 */
function AccountCell({ instalment }: { instalment: Pick<InstalmentView, "actualPayments" | "method" | "reference"> }) {
  return (
    <div className="w-28" data-slot="instalment-accounts">
      {instalment.actualPayments.length ? (
        <ActualPaymentsList entries={instalment.actualPayments} limit={3} className="text-xs" />
      ) : instalment.method ? (
        <p className="truncate" title={instalment.method}>
          {instalment.method}
        </p>
      ) : (
        <span className="text-subtle-foreground">—</span>
      )}
      {instalment.reference ? (
        <p className="mt-0.5 truncate text-xs text-muted-foreground" title={instalment.reference}>
          {instalment.reference}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Saved actual payment entries as a muted line ("Paid as MIG USA USD 1,000.00 · CAD 300.00"), nothing when
 * there are none (stacked layout). Each entry ("account currency amount") stays on one line and the line
 * wraps between entries; an entry wider than the line has its account cut short (never its amount),
 * the whole entry in its tooltip.
 * Reference only: shown entry by entry, never summed or converted.
 */
function ActualPaidAs({ entries }: { entries: InstalmentView["actualPayments"] }) {
  if (!entries.length) return null;
  return (
    <p className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-muted-foreground" data-slot="actual-paid-as">
      <span>Paid as</span>
      {entries.map((entry, index) => {
        const amount = `${entry.currency} ${groupActualAmount(entry.amount)}`;
        return (
          <span
            key={entry.id}
            className="flex max-w-full min-w-0 items-baseline gap-1"
            title={entry.method ? `${entry.method} · ${amount}` : amount}
          >
            {entry.method ? <span className="min-w-0 truncate">{entry.method}</span> : null}
            {/* The amount is never cut; the "·" stays with the entry before it, so a wrapped line never starts with one. */}
            <span className="shrink-0 whitespace-nowrap tabular">
              {amount}
              {index < entries.length - 1 ? <span className="text-subtle-foreground"> ·</span> : null}
            </span>
          </span>
        );
      })}
    </p>
  );
}

type LeftToPayInput = Pick<InstalmentView, "status" | "outstandingCents" | "amountReceivedCents">;

/** "Left to pay" shows only while something is still owed on a live (not paid/waived) instalment. */
function hasLeftToPay(instalment: LeftToPayInput) {
  return instalment.status !== "PAID" && instalment.status !== "WAIVED" && instalment.outstandingCents > 0;
}

/** Partially paid or overdue balances are flagged in red; untouched pending ones stay neutral. */
function isLeftToPayLate(instalment: LeftToPayInput) {
  return instalment.amountReceivedCents > 0 || instalment.status === "MISSED";
}
