"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Currency, PlanStatus, VerificationStatus } from "@prisma/client";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { Money } from "@/components/money";
import { AttachButton } from "@/components/attachment-dialog";
import { ProofGallery, type ExistingProof } from "@/components/proof-picker";
import { StatusBadge } from "@/components/status-badge";
import { VERIFICATION_LABELS } from "@/components/verification-badge";
import { send } from "@/lib/client-api";
import { formatDisplayDate, formatTimestamp } from "@/lib/dates";
import type { InstalmentStatus } from "@/lib/instalment-status";
import { centsToInput, formatMoney } from "@/lib/money";

type Row = {
  instalmentId: string;
  consultantId: string;
  consultantName: string;
  currency: Currency;
  planLabel: string;
  planStatus: PlanStatus;
  sequence: number;
  dueDate: string;
  amountDueCents: number;
  amountReceivedCents: number;
  outstandingCents: number;
  dateReceived: string | null;
  method: string | null;
  reference: string | null;
  status: InstalmentStatus;
  verificationStatus: VerificationStatus;
  verifiedByName: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  proofs: ExistingProof[];
};

export function QuickUpdateTable({
  rows,
  canRecord,
  today,
  methods,
  currentUserId,
  canRemoveAny,
}: {
  rows: Row[];
  canRecord: boolean;
  today: string;
  /** Active payment method names, in display order. */
  methods: string[];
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
  //   ≥ 64rem  table; each editable row holds two stacked 28px controls per column (~78px rows)
  //   < 64rem  one block per instalment (inputs 4-up from 40rem, 2-up on phones)
  return (
    <DataTableShell>
      <div className="@container">
      <div className="hidden @min-[64rem]:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Consultant</TableHead>
              <TableHead className="text-right">Amount due</TableHead>
              <TableHead className="text-right">Left to pay</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Received</TableHead>
              <TableHead>Method / Reference</TableHead>
              {canRecord ? <TableHead className="text-right">Update</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <QuickRow key={rowKey(row)} row={row} canRecord={canRecord} today={today} methods={methods} currentUserId={currentUserId} canRemoveAny={canRemoveAny} />
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="divide-y divide-border @min-[64rem]:hidden">
        {rows.map((row) => (
          <QuickRow key={rowKey(row)} row={row} canRecord={canRecord} today={today} methods={methods} currentUserId={currentUserId} canRemoveAny={canRemoveAny} stacked />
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
  return [row.instalmentId, row.amountReceivedCents, row.dateReceived, row.method, row.reference].join("|");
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
  currentUserId,
  canRemoveAny,
  stacked = false,
}: {
  row: Row;
  canRecord: boolean;
  today: string;
  methods: string[];
  currentUserId: string;
  canRemoveAny: boolean;
  stacked?: boolean;
}) {
  const router = useRouter();
  const [amount, setAmount] = useState(row.amountReceivedCents ? centsToInput(row.amountReceivedCents) : "");
  const [dateReceived, setDateReceived] = useState(row.dateReceived ?? "");
  const [method, setMethod] = useState(row.method ?? "");
  const [reference, setReference] = useState(row.reference ?? "");
  const [pending, setPending] = useState(false);
  // Closed plans reject new payments (see recordPayment), so their rows are read-only here too.
  const closed = row.planStatus === "CANCELLED" || row.planStatus === "CLOSED_EARLY";
  const closedLabel = row.planStatus === "CANCELLED" ? "Cancelled plan" : row.planStatus === "CLOSED_EARLY" ? "Closed early" : null;
  const locked = !canRecord || closed;
  const left = leftToPay(row);

  async function save(markPaid: boolean) {
    setPending(true);
    try {
      const saved = await send<{
        amountReceivedCents: number;
        dateReceived: string | null;
        method: string | null;
        reference: string | null;
      }>(`/api/instalments/${row.instalmentId}`, "PATCH", {
        amountReceived: markPaid ? centsToInput(row.amountDueCents) : amount || "0",
        dateReceived: markPaid ? dateReceived || today : dateReceived || null,
        method: method || null,
        reference: reference || null,
        markPaid,
      });
      // Show what was saved straight away (the refresh that re-keys this row can arrive later),
      // so a quick second Save after "Mark paid" does not send the old empty amount.
      setAmount(saved.amountReceivedCents ? centsToInput(saved.amountReceivedCents) : "");
      setDateReceived(saved.dateReceived ?? "");
      setMethod(saved.method ?? "");
      setReference(saved.reference ?? "");
      toast.success(`${row.consultantName} updated. Waiting for verification.`);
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
          <p className="text-[13px] text-muted-foreground">
            {row.planStatus === "CANCELLED" ? "Plan cancelled." : row.planStatus === "CLOSED_EARLY" ? "Plan closed early." : "Read only."} Received{" "}
            <Money cents={row.amountReceivedCents} currency={row.currency} className="font-medium text-foreground" />
            {row.dateReceived ? <span className="tabular"> · {formatDisplayDate(row.dateReceived)}</span> : ""}
            {row.method ? ` · ${row.method}` : ""}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-2 @min-[40rem]:grid-cols-4">
              <Input inputMode="decimal" aria-label="Amount received" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Amount" className="tabular" />
              <Input type="date" aria-label="Date received" value={dateReceived} onChange={(event) => setDateReceived(event.target.value)} className="tabular" />
              <MethodSelect value={method} onChange={setMethod} methods={methods} saved={row.method} className="w-full" />
              <Input aria-label="Reference" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Reference" />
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
      <TableCell className="max-w-0 min-w-40">
        <div className="truncate">{nameLink}</div>
        <p className="truncate text-xs text-muted-foreground" title={`${row.planLabel} · #${row.sequence}`}>
          {planLine}
        </p>
      </TableCell>
      <TableCell className="w-px text-right">
        <Money cents={row.amountDueCents} currency={row.currency} className="font-medium" />
        <p className="text-xs text-muted-foreground tabular">{formatDisplayDate(row.dueDate)}</p>
      </TableCell>
      <TableCell className="w-px text-right tabular">
        {left ? (
          <Money cents={left.cents} currency={row.currency} className={left.urgent ? "font-medium text-danger" : "text-foreground"} />
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
      <TableCell className="w-px">
        <div className="flex flex-col items-start gap-1">
          <StatusBadge status={row.status} />
          <VerificationTag row={row} />
          {/* Proofs sit with the status, so they don't widen the Update column. */}
          {proofs}
        </div>
        {closedLabel ? <p className="text-xs text-muted-foreground">{closedLabel}</p> : null}
        {rejection}
      </TableCell>
      <TableCell className="w-px">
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
      <TableCell className="w-px">
        {locked ? (
          <>
            <p>{row.method ?? "—"}</p>
            <p className="text-xs text-muted-foreground">{row.reference ?? "—"}</p>
          </>
        ) : (
          <div className="grid w-32 gap-1.5">
            <MethodSelect size="sm" value={method} onChange={setMethod} methods={methods} saved={row.method} className="w-full" />
            <Input className="h-7 text-[13px]" aria-label={`Reference for ${row.consultantName}`} value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Reference" />
          </div>
        )}
      </TableCell>
      {canRecord ? (
        <TableCell className="w-px">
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

function MethodSelect({
  value,
  onChange,
  methods,
  saved,
  size = "default",
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  methods: string[];
  /** The instalment's stored method, kept as an option when it is no longer active. */
  saved: string | null;
  size?: "sm" | "default";
  className?: string;
}) {
  return (
    <NativeSelect
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label="Payment method"
      size={size}
      className={className}
      selectClassName="w-full"
    >
      <option value="">Method</option>
      {methods.map((item) => (
        <option key={item} value={item}>
          {item}
        </option>
      ))}
      {/* The saved method was turned off or renamed since: keep it selectable so it still shows and re-saves as is. */}
      {saved && !methods.includes(saved) ? <option value={saved}>{saved} (off)</option> : null}
    </NativeSelect>
  );
}
