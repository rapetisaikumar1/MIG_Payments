"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { PlanStatus, VerificationStatus } from "@prisma/client";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { Money } from "@/components/money";
import { AttachButton } from "@/components/attachment-dialog";
import {
  ActualPaymentsCell,
  ActualPaymentsEditor,
  ActualPaymentsList,
  draftsChanged,
  draftsError,
  draftsPayload,
  receivedRuleError,
  resultingReceivedCents,
  toDrafts,
  ACTUAL_PAYMENT_REQUIRED,
  type ActualPaymentDraft,
} from "@/components/actual-payments";
import { ProofGallery, type ExistingProof } from "@/components/proof-picker";
import { StatusBadge } from "@/components/status-badge";
import { VERIFICATION_LABELS } from "@/components/verification-badge";
import type { CurrencyChoice, SavedActualPayment } from "@/lib/actual-payments-client";
import { send } from "@/lib/client-api";
import { formatDisplayDate, formatTimestamp } from "@/lib/dates";
import type { InstalmentStatus } from "@/lib/instalment-status";
import { centsToInput, formatMoney } from "@/lib/money";

type Row = {
  instalmentId: string;
  consultantId: string;
  consultantName: string;
  currency: string;
  planLabel: string;
  planStatus: PlanStatus;
  sequence: number;
  dueDate: string;
  amountDueCents: number;
  amountReceivedCents: number;
  outstandingCents: number;
  dateReceived: string | null;
  notes: string | null;
  status: InstalmentStatus;
  verificationStatus: VerificationStatus;
  verifiedByName: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  proofs: ExistingProof[];
  /** Reference-only actual payment entries (never counted in any total or status). */
  actualPayments: SavedActualPayment[];
};

export function QuickUpdateTable({
  rows,
  canRecord,
  today,
  methods,
  accountCurrencies,
  currencies,
  currentUserId,
  canRemoveAny,
}: {
  rows: Row[];
  canRecord: boolean;
  today: string;
  /** Active account (payment method) names, in display order, for the actual payment entries. */
  methods: string[];
  /** Account name → currency code: picking an account prefills an empty Currency. */
  accountCurrencies?: Record<string, string>;
  /** Active currencies for the actual payment entries. */
  currencies: CurrencyChoice[];
  /** The signed-in user (may remove the files they uploaded). */
  currentUserId: string;
  /** The user may remove anyone's files (payment:verify). */
  canRemoveAny: boolean;
}) {
  if (!rows.length) {
    return (
      <EmptyState
        title="Nothing due this month"
        description="Choose another month, or create a plan when a consultant lands a role."
      />
    );
  }

  // Layout follows the width of the list itself (container query), not the viewport, so the sidebar,
  // a scrollbar, a long file count or a different font can't push the table into overflow:
  //   ≥ 67.5rem  table; each editable row holds two stacked 28px controls per column (~78px rows).
  //              Its narrowest is ~1073px (6-digit amounts, "Awaiting verification", 8px padding
  //              between the middle columns), just inside a 1366px window with the sidebar open
  //              (1084px), so the columns stay narrow: don't widen them. Left to pay sits just
  //              before Update. Actual payments are a
  //              short list there (amount, account muted beneath), edited in a popover; Notes is one input.
  //   < 67.5rem  one block per instalment (inputs 4-up from 40rem, 2-up on phones)
  return (
    <DataTableShell>
      <div className="@container">
      <div className="hidden @min-[67.5rem]:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Consultant</TableHead>
              <TableHead className="px-2 text-right">Amount due</TableHead>
              <TableHead className="px-2">Status</TableHead>
              <TableHead className="px-2">Received</TableHead>
              <TableHead className="px-2">Actual payment</TableHead>
              <TableHead className="px-2">Notes</TableHead>
              <TableHead className="px-2 text-right">Left to pay</TableHead>
              {canRecord ? <TableHead className="pl-2 text-right">Update</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <QuickRow key={rowKey(row)} row={row} canRecord={canRecord} today={today} methods={methods} accountCurrencies={accountCurrencies} currencies={currencies} currentUserId={currentUserId} canRemoveAny={canRemoveAny} />
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="divide-y divide-border @min-[67.5rem]:hidden">
        {rows.map((row) => (
          <QuickRow key={rowKey(row)} row={row} canRecord={canRecord} today={today} methods={methods} accountCurrencies={accountCurrencies} currencies={currencies} currentUserId={currentUserId} canRemoveAny={canRemoveAny} stacked />
        ))}
      </ul>
      </div>
    </DataTableShell>
  );
}

/**
 * The row's inputs are local state seeded from the saved values. Keying on those values resets
 * the inputs when a save (or someone else) changes them; otherwise, after "Mark paid", the row
 * would still hold the old empty amount and its next Save would clear the payment.
 */
function rowKey(row: Row) {
  const actual = row.actualPayments
    .map((entry) => `${entry.id}:${entry.method ?? ""}:${entry.currency}:${entry.amount}`)
    .join(",");
  return [row.instalmentId, row.amountReceivedCents, row.dateReceived, row.notes, actual].join("|");
}

/**
 * What is still owed on the instalment, from the saved row (not the unsaved Received input).
 * Nothing for paid/waived rows; red once money is overdue or partly received.
 */
function leftToPay(row: Row): { cents: number; urgent: boolean } | null {
  if (row.status === "PAID" || row.status === "WAIVED" || row.outstandingCents <= 0) return null;
  return { cents: row.outstandingCents, urgent: row.amountReceivedCents > 0 || row.status === "MISSED" };
}

const verificationVariant ={ PENDING: "violet", CONFIRMED: "success", REJECTED: "danger" } as const;

/** One-line verification state for dense rows; who/when/why moves to the tooltip (reason also shown inline when rejected). */
function VerificationTag({ row }: { row: Row }) {
  if (row.verificationStatus === "NONE") return null;
  const who = row.verifiedByName && row.verifiedAt ? `${row.verifiedByName} · ${formatTimestamp(new Date(row.verifiedAt))}` : null;
  const title = [who, row.verificationStatus === "REJECTED" ? row.rejectionReason : null].filter(Boolean).join(" — ") || undefined;
  return (
    <Badge variant={verificationVariant[row.verificationStatus]} data-verification={row.verificationStatus} title={title}>
      {VERIFICATION_LABELS[row.verificationStatus]}
    </Badge>
  );
}

function QuickRow({
  row,
  canRecord,
  today,
  methods,
  accountCurrencies,
  currencies,
  currentUserId,
  canRemoveAny,
  stacked = false,
}: {
  row: Row;
  canRecord: boolean;
  today: string;
  methods: string[];
  accountCurrencies?: Record<string, string>;
  currencies: CurrencyChoice[];
  currentUserId: string;
  canRemoveAny: boolean;
  stacked?: boolean;
}) {
  const router = useRouter();
  const [amount, setAmount] = useState(row.amountReceivedCents ? centsToInput(row.amountReceivedCents) : "");
  const [dateReceived, setDateReceived] = useState(row.dateReceived ?? "");
  const [notes, setNotes] = useState(row.notes ?? "");
  // The payment inputs as last saved (same reason as savedActual below).
  const [savedPayment, setSavedPayment] = useState(() => ({ amount, dateReceived, notes }));
  // Actual payment entries: the last saved ones (the PUT response comes before the refresh that re-keys the row).
  const [savedActual, setSavedActual] = useState(row.actualPayments);
  const [actual, setActual] = useState<ActualPaymentDraft[]>(() => toDrafts(row.actualPayments));
  // Set when a save is refused for a half-filled entry, so the editor marks it.
  const [actualErrors, setActualErrors] = useState(false);
  // The table cell's actual payment popover (it edits the drafts above; Save sends them).
  const [actualOpen, setActualOpen] = useState(false);
  const [pending, setPending] = useState(false);
  // Closed plans reject new payments (see recordPayment), so their rows are read-only here too.
  const closed = row.planStatus === "CANCELLED" || row.planStatus === "CLOSED_EARLY";
  const closedLabel = row.planStatus === "CANCELLED" ? "Cancelled plan" : row.planStatus === "CLOSED_EARLY" ? "Closed early" : null;
  const locked = !canRecord || closed;
  const left = leftToPay(row);

  async function save(markPaid: boolean) {
    // Checked before anything is sent, so a bad entry doesn't leave the row half saved.
    const actualProblem = draftsError(actual);
    setActualErrors(!!actualProblem);
    // Money received needs an actual payment entry, and entries need money received (amounts never compared).
    const ruleProblem = actualProblem
      ? null
      : receivedRuleError(resultingReceivedCents(amount, markPaid, row.amountDueCents), actual);
    if (actualProblem || ruleProblem) {
      // In the table the entries are edited in a popover: open it on the flagged entry (or to add one).
      if (!stacked && (actualProblem || ruleProblem === ACTUAL_PAYMENT_REQUIRED)) setActualOpen(true);
      toast.error(`${row.consultantName}: ${actualProblem ?? ruleProblem}`);
      return;
    }
    const actualChanged = draftsChanged(actual, savedActual);
    // Only the reference-only entries changed: leave the payment (amount, date, notes) alone (no
    // payment audit row, sync or "waiting for verification"), since they never affect it.
    const sendPayment =
      markPaid ||
      !actualChanged ||
      amount !== savedPayment.amount ||
      dateReceived !== savedPayment.dateReceived ||
      notes !== savedPayment.notes;
    setPending(true);
    try {
      if (sendPayment) {
        // One request saves the payment and its actual payment entries together (the server checks
        // the rule between them and refuses both if either is wrong). No method or reference: the
        // server keeps the stored ones (methods now live on the entries).
        const saved = await send<{
          amountReceivedCents: number;
          dateReceived: string | null;
          notes: string | null;
          actualPayments?: SavedActualPayment[];
        }>(`/api/instalments/${row.instalmentId}`, "PATCH", {
          amountReceived: markPaid ? centsToInput(row.amountDueCents) : amount || "0",
          dateReceived: markPaid ? dateReceived || today : dateReceived || null,
          notes: notes.trim() || null,
          markPaid,
          actualPayments: draftsPayload(actual),
        });
        // Show what was saved straight away (the refresh that re-keys this row can arrive later),
        // so a quick second Save after "Mark paid" does not send the old empty amount.
        const next = {
          amount: saved.amountReceivedCents ? centsToInput(saved.amountReceivedCents) : "",
          dateReceived: saved.dateReceived ?? "",
          notes: saved.notes ?? "",
        };
        setAmount(next.amount);
        setDateReceived(next.dateReceived);
        setNotes(next.notes);
        setSavedPayment(next);
        if (Array.isArray(saved.actualPayments)) {
          setSavedActual(saved.actualPayments);
          setActual(toDrafts(saved.actualPayments));
        }
      } else {
        try {
          const { entries } = await send<{ entries: SavedActualPayment[] }>(
            `/api/instalments/${row.instalmentId}/actual-payments`,
            "PUT",
            { entries: draftsPayload(actual) },
          );
          setSavedActual(entries);
          setActual(toDrafts(entries));
        } catch (error) {
          const reason = error instanceof Error ? error.message : "Something went wrong. Try again.";
          throw new Error(`${row.consultantName}: the actual payment was not saved. ${reason}`);
        }
      }
      toast.success(
        sendPayment ? `${row.consultantName} updated. Waiting for verification.` : `${row.consultantName}: actual payment saved.`,
      );
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update");
    } finally {
      setPending(false);
    }
  }

  const nameLink = (
    <Link
      href={`/consultants/${row.consultantId}`}
      className="font-medium text-foreground hover:underline"
    >
      {row.consultantName}
    </Link>
  );

  const planLine = (
    <>
      {row.planLabel} <span className="text-subtle-foreground">·</span> <span className="tabular">#{row.sequence}</span>
    </>
  );

  const rejection =
    row.verificationStatus === "REJECTED" && row.rejectionReason ? (
      <p className="truncate text-xs text-danger" title={row.rejectionReason}>
        {row.rejectionReason}
      </p>
    ) : null;

  // Existing proofs as small thumbnails (the gallery's 36px tiles are scaled down to fit a dense row).
  // In a table cell (sized to its content) a wrapping gallery would stack one tile per line, so
  // there it is capped at four tiles per line.
  const proofs = row.proofs.length ? (
    <div className={stacked ? "[&_button]:size-7" : "w-max max-w-[7.75rem] [&_button]:size-7"}>
      <ProofGallery proofs={row.proofs} />
    </div>
  ) : null;

  // Files upload on their own from the attachment dialog (not with Save / Mark paid).
  const picker = (
    <AttachButton
      instalmentId={row.instalmentId}
      title={`Instalment ${row.sequence} · ${row.consultantName}`}
      description={`Due ${formatDisplayDate(row.dueDate)} · ${formatMoney(row.amountDueCents, row.currency)}`}
      existing={row.proofs}
      currentUserId={currentUserId}
      canRemoveAny={canRemoveAny}
    />
  );

  const saveButtons = (
    <>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => save(false)}>
        {pending ? "Saving…" : "Save"}
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => save(true)}>
        Mark paid
      </Button>
    </>
  );

  if (stacked) {
    return (
      <li className="grid grid-cols-1 gap-3 px-4 py-3" data-status={row.status}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 text-[13px]">
            {nameLink}
            <p className="truncate text-xs text-muted-foreground" title={`${row.planLabel} · #${row.sequence}`}>{planLine}</p>
          </div>
          <div className="shrink-0 text-right text-[13px]">
            <Money cents={row.amountDueCents} currency={row.currency} className="font-medium" />
            {left ? (
              <p className={`text-xs tabular ${left.urgent ? "font-medium text-danger" : "text-foreground"}`}>
                <Money cents={left.cents} currency={row.currency} /> left
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground tabular">Due {formatDisplayDate(row.dueDate)}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge status={row.status} />
          <VerificationTag row={row} />
          {closedLabel ? <span className="text-xs text-muted-foreground">{closedLabel}</span> : null}
          {proofs ? <div className="ml-auto">{proofs}</div> : null}
        </div>
        {rejection}
        {locked ? (
          <div className="grid gap-0.5 text-[13px] text-muted-foreground">
            <p>
              {row.planStatus === "CANCELLED" ? "Plan cancelled." : row.planStatus === "CLOSED_EARLY" ? "Plan closed early." : "Read only."} Received{" "}
              <Money cents={row.amountReceivedCents} currency={row.currency} className="font-medium text-foreground" />
              {row.dateReceived ? <span className="tabular"> · {formatDisplayDate(row.dateReceived)}</span> : ""}
            </p>
            {row.notes ? (
              <p className="text-xs break-words" data-slot="instalment-notes">
                Notes <span className="text-foreground">{row.notes}</span>
              </p>
            ) : null}
            {row.actualPayments.length ? (
              <div className="flex flex-wrap items-baseline gap-x-1.5 text-xs">
                <span>Actual payment</span>
                <ActualPaymentsList entries={row.actualPayments} className="text-foreground" />
              </div>
            ) : null}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-2 @min-[40rem]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)]">
              <Input inputMode="decimal" aria-label="Amount received" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Amount" className="text-right tabular" />
              <Input type="date" aria-label="Date received" value={dateReceived} onChange={(event) => setDateReceived(event.target.value)} className="tabular" />
              <Input aria-label="Notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Notes" maxLength={500} className="col-span-2 @min-[40rem]:col-span-1" />
            </div>
            <div role="group" aria-labelledby={`actual-label-${row.instalmentId}`} className="grid gap-1.5">
              <p id={`actual-label-${row.instalmentId}`} className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Actual payment</span>{" "}
                For reference only. Not counted in any totals.
              </p>
              <ActualPaymentsEditor
                idPrefix={`actual-stacked-${row.instalmentId}`}
                labelFor={row.consultantName}
                value={actual}
                onChange={setActual}
                methods={methods}
                accountCurrencies={accountCurrencies}
                currencies={currencies}
                disabled={pending}
                showErrors={actualErrors}
                className="@min-[40rem]:max-w-lg"
              />
            </div>
            <div className="flex flex-wrap items-start gap-2">
              <div className="min-w-0">{picker}</div>
              <div className="ml-auto flex gap-2">{saveButtons}</div>
            </div>
          </>
        )}
      </li>
    );
  }

  return (
    <TableRow data-status={row.status}>
      <TableCell className="max-w-0 min-w-30">
        {/* The column is narrow at 1366px: wrap the name to a second line rather than cut it off. */}
        <div className="line-clamp-2 break-words whitespace-normal" title={row.consultantName}>{nameLink}</div>
        <p className="truncate text-xs text-muted-foreground" title={`${row.planLabel} · #${row.sequence}`}>
          {planLine}
        </p>
      </TableCell>
      <TableCell className="w-px px-2 text-right">
        <Money cents={row.amountDueCents} currency={row.currency} className="font-medium" />
        <p className="text-xs text-muted-foreground tabular">{formatDisplayDate(row.dueDate)}</p>
      </TableCell>
      <TableCell className="w-px px-2">
        <div className="flex flex-col items-start gap-1">
          <StatusBadge status={row.status} />
          <VerificationTag row={row} />
          {/* Proofs sit with the status, so they don't widen the Update column. */}
          {proofs}
        </div>
        {closedLabel ? <p className="text-xs text-muted-foreground">{closedLabel}</p> : null}
        {rejection}
      </TableCell>
      <TableCell className="w-px px-2">
        {locked ? (
          <>
            <Money cents={row.amountReceivedCents} currency={row.currency} className="font-medium" />
            <p className="text-xs text-muted-foreground tabular">{row.dateReceived ? formatDisplayDate(row.dateReceived) : "—"}</p>
          </>
        ) : (
          <div className="grid w-32 gap-1.5">
            <Input className="h-7 text-right text-[13px] tabular" inputMode="decimal" aria-label={`Amount received for ${row.consultantName}`} value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0.00" />
            <Input className="h-7 text-[13px] tabular" type="date" aria-label={`Date received for ${row.consultantName}`} value={dateReceived} onChange={(event) => setDateReceived(event.target.value)} />
          </div>
        )}
      </TableCell>
      <TableCell className="w-px px-2" data-slot="actual-payment-cell">
        {locked ? (
          <ActualPaymentsList entries={row.actualPayments} limit={3} className="w-30 text-xs" />
        ) : (
          <ActualPaymentsCell
            idPrefix={`actual-${row.instalmentId}`}
            labelFor={row.consultantName}
            value={actual}
            saved={savedActual}
            onChange={setActual}
            methods={methods}
            accountCurrencies={accountCurrencies}
            currencies={currencies}
            open={actualOpen}
            onOpenChange={setActualOpen}
            disabled={pending}
            showErrors={actualErrors}
          />
        )}
      </TableCell>
      <TableCell className="w-px px-2">
        {locked ? (
          row.notes ? (
            <p className="line-clamp-3 w-28 text-xs break-words whitespace-normal" title={row.notes} data-slot="instalment-notes">
              {row.notes}
            </p>
          ) : (
            <span className="text-muted-foreground">—</span>
          )
        ) : (
          <Input
            className="h-7 w-28 text-[13px]"
            aria-label={`Notes for ${row.consultantName}`}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Notes"
            maxLength={500}
            title={notes || undefined}
          />
        )}
      </TableCell>
      <TableCell className="w-px px-2 text-right tabular">
        {left ? (
          <Money cents={left.cents} currency={row.currency} className={left.urgent ? "font-medium text-danger" : "text-foreground"} />
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
      {canRecord ? (
        <TableCell className="w-px pl-2">
          {locked ? null : (
            <div className="flex flex-col items-end gap-1.5">
              {picker}
              <div className="flex items-center gap-1.5">{saveButtons}</div>
            </div>
          )}
        </TableCell>
      ) : null}
    </TableRow>
  );
}
