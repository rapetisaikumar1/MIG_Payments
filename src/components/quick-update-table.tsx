"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Currency, PlanStatus, VerificationStatus } from "@prisma/client";
import { toast } from "sonner";
import { CalendarCheck, Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { Money } from "@/components/money";
import { ProofGallery, ProofPicker, type ExistingProof } from "@/components/proof-picker";
import { StatusBadge } from "@/components/status-badge";
import { VerificationBadge } from "@/components/verification-badge";
import { send, uploadProofFiles } from "@/lib/client-api";
import { formatDisplayDate } from "@/lib/dates";
import type { InstalmentStatus } from "@/lib/instalment-status";
import { centsToInput } from "@/lib/money";
import { PAYMENT_METHODS } from "@/lib/validators";

type Row = {
  instalmentId: string;
  consultantId: string;
  consultantName: string;
  phone: string;
  email: string;
  currency: Currency;
  planLabel: string;
  planStatus: PlanStatus;
  sequence: number;
  dueDate: string;
  amountDueCents: number;
  amountReceivedCents: number;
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

export function QuickUpdateTable({ rows, canRecord, today }: { rows: Row[]; canRecord: boolean; today: string }) {
  if (!rows.length) {
    return (
      <EmptyState
        icon={CalendarCheck}
        title="Nothing due this month"
        description="Choose another month, or create a plan when a consultant lands a role."
      />
    );
  }

  return (
    <DataTableShell
      title="Instalments"
      description={canRecord ? "Enter what was received, attach a screenshot, then save or mark paid." : undefined}
      actions={<Badge variant="secondary">{rows.length}</Badge>}
    >
      <div className="hidden xl:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-44">Consultant</TableHead>
              <TableHead className="text-right tabular">Amount due</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className={canRecord ? undefined : "text-right"}>Received</TableHead>
              <TableHead>Method / Reference</TableHead>
              {canRecord ? <TableHead>Update</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <QuickRow key={row.instalmentId} row={row} canRecord={canRecord} today={today} />
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="divide-y divide-border xl:hidden">
        {rows.map((row) => (
          <QuickRow key={row.instalmentId} row={row} canRecord={canRecord} today={today} stacked />
        ))}
      </ul>
    </DataTableShell>
  );
}

function QuickRow({ row, canRecord, today, stacked = false }: { row: Row; canRecord: boolean; today: string; stacked?: boolean }) {
  const router = useRouter();
  const [amount, setAmount] = useState(row.amountReceivedCents ? centsToInput(row.amountReceivedCents) : "");
  const [dateReceived, setDateReceived] = useState(row.dateReceived ?? "");
  const [method, setMethod] = useState(row.method ?? "");
  const [reference, setReference] = useState(row.reference ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [pending, setPending] = useState(false);
  // Closed plans reject new payments (see recordPayment), so their rows are read-only here too.
  const closed = row.planStatus === "CANCELLED" || row.planStatus === "CLOSED_EARLY";
  const closedLabel = row.planStatus === "CANCELLED" ? "Cancelled plan" : row.planStatus === "CLOSED_EARLY" ? "Closed early" : null;
  const locked = !canRecord || closed;

  async function save(markPaid: boolean) {
    setPending(true);
    try {
      await send(`/api/instalments/${row.instalmentId}`, "PATCH", {
        amountReceived: markPaid ? centsToInput(row.amountDueCents) : amount || "0",
        dateReceived: markPaid ? dateReceived || today : dateReceived || null,
        method: method || null,
        reference: reference || null,
        markPaid,
      });
      if (files.length) await uploadProofFiles(row.instalmentId, files);
      setFiles([]);
      toast.success(`${row.consultantName} updated. Waiting for verification.`);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update");
    } finally {
      setPending(false);
    }
  }

  const identity = (
    <div className="min-w-0">
      <Link href={`/consultants/${row.consultantId}`} className="font-medium text-foreground hover:underline">
        {row.consultantName}
      </Link>
      <p className="text-xs text-muted-foreground">
        {row.planLabel} · #{row.sequence}
      </p>
      <p className="truncate text-xs text-muted-foreground">
        {row.phone} · {row.email}
      </p>
      {row.verificationStatus !== "NONE" ? (
        <div className="mt-1.5">
          <VerificationBadge
            status={row.verificationStatus}
            verifier={row.verifiedByName}
            verifiedAt={row.verifiedAt}
            reason={row.rejectionReason}
          />
        </div>
      ) : null}
      {row.proofs.length ? (
        <div className="mt-2">
          <ProofGallery proofs={row.proofs} />
        </div>
      ) : null}
    </div>
  );

  const picker = (
    <ProofPicker
      compact
      existing={[]}
      pending={files}
      onAdd={(next) => setFiles((current) => [...current, ...next].slice(0, 8))}
      onRemovePending={(index) => setFiles((current) => current.filter((_, item) => item !== index))}
    />
  );

  const actions = (
    <div className="flex gap-2">
      <Button size="sm" disabled={pending} onClick={() => save(false)}>
        {pending ? "Saving…" : "Save"}
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => save(true)}>
        <Check aria-hidden data-icon="inline-start" />
        Mark paid
      </Button>
    </div>
  );

  if (stacked) {
    return (
      <li className="px-4 py-4" data-status={row.status}>
        <div className="flex items-start justify-between gap-3">
          {identity}
          <div className="flex shrink-0 flex-col items-end gap-1">
            <StatusBadge status={row.status} />
            {closedLabel ? <span className="text-xs text-muted-foreground">{closedLabel}</span> : null}
          </div>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-3 rounded-md bg-muted/60 px-3 py-2.5 text-[13px]">
          <div>
            <dt className="text-xs text-muted-foreground">Due</dt>
            <dd className="tabular">{formatDisplayDate(row.dueDate)}</dd>
          </div>
          <div className="text-right">
            <dt className="text-xs text-muted-foreground">Amount due</dt>
            <dd className="font-medium">
              <Money cents={row.amountDueCents} currency={row.currency} />
            </dd>
          </div>
        </dl>
        {locked ? (
          <p className="mt-3 text-[13px] text-muted-foreground">
            {row.planStatus === "CANCELLED" ? "Plan cancelled." : row.planStatus === "CLOSED_EARLY" ? "Plan closed early." : "Read only."} Received{" "}
            <Money cents={row.amountReceivedCents} currency={row.currency} className="font-medium text-foreground" />
            {row.dateReceived ? ` · ${formatDisplayDate(row.dateReceived)}` : ""}
            {row.method ? ` · ${row.method}` : ""}
          </p>
        ) : (
          <div className="mt-3 grid gap-3">
            <div className="grid gap-2 min-[420px]:grid-cols-2">
              <Input inputMode="decimal" aria-label="Amount received" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Amount received" className="tabular" />
              <Input type="date" aria-label="Date received" value={dateReceived} onChange={(event) => setDateReceived(event.target.value)} />
              <MethodSelect value={method} onChange={setMethod} className="w-full" />
              <Input aria-label="Reference" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Reference" />
            </div>
            {picker}
            {actions}
          </div>
        )}
      </li>
    );
  }

  return (
    <TableRow className="align-top" data-status={row.status}>
      <TableCell className="max-w-56 min-w-44 whitespace-normal">{identity}</TableCell>
      <TableCell className="text-right tabular">
        <p className="font-medium">
          <Money cents={row.amountDueCents} currency={row.currency} />
        </p>
        <p className="text-xs text-muted-foreground">Due {formatDisplayDate(row.dueDate)}</p>
      </TableCell>
      <TableCell>
        <StatusBadge status={row.status} />
        {closedLabel ? <p className="mt-1 text-xs text-muted-foreground">{closedLabel}</p> : null}
      </TableCell>
      <TableCell className={canRecord ? undefined : "text-right"}>
        {locked ? (
          <>
            <p className="font-medium tabular">
              <Money cents={row.amountReceivedCents} currency={row.currency} />
            </p>
            <p className="text-xs text-muted-foreground tabular">{row.dateReceived ? formatDisplayDate(row.dateReceived) : "—"}</p>
          </>
        ) : (
          <div className="grid w-36 gap-1.5">
            <Input className="h-8 text-right tabular" inputMode="decimal" aria-label={`Amount received for ${row.consultantName}`} value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0.00" />
            <Input className="h-8" type="date" aria-label={`Date received for ${row.consultantName}`} value={dateReceived} onChange={(event) => setDateReceived(event.target.value)} />
          </div>
        )}
      </TableCell>
      <TableCell>
        {locked ? (
          <>
            <p>{row.method ?? "—"}</p>
            <p className="text-xs text-muted-foreground">{row.reference ?? "—"}</p>
          </>
        ) : (
          <div className="grid w-32 gap-1.5">
            <MethodSelect size="sm" value={method} onChange={setMethod} className="w-full" />
            <Input className="h-8" aria-label={`Reference for ${row.consultantName}`} value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Reference" />
          </div>
        )}
      </TableCell>
      {canRecord ? (
        <TableCell className="whitespace-normal">
          {locked ? null : (
            <div className="flex w-40 flex-col gap-2">
              {picker}
              {actions}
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
  size = "default",
  className,
}: {
  value: string;
  onChange: (value: string) => void;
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
      {PAYMENT_METHODS.map((item) => (
        <option key={item} value={item}>
          {item}
        </option>
      ))}
    </NativeSelect>
  );
}
