"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Currency, PlanStatus, VerificationStatus } from "@prisma/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Money } from "@/components/money";
import { ProofGallery, ProofPicker, type ExistingProof } from "@/components/proof-picker";
import { StatusBadge } from "@/components/status-badge";
import { VerificationBadge } from "@/components/verification-badge";
import { send, uploadProofFiles } from "@/lib/client-api";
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
      <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
        <p className="font-display text-2xl">Nothing due this month</p>
        <p className="mt-2 text-sm text-muted-foreground">Choose another month, or create a plan when a consultant lands a role.</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-card ring-1 ring-foreground/10">
      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full min-w-[1180px] text-sm">
          <thead className="bg-muted/70 text-left text-xs tracking-wide text-muted-foreground uppercase">
            <tr>
              <th className="min-w-56 px-4 py-3 font-medium">Consultant</th>
              <th className="px-3 py-3 font-medium whitespace-nowrap">Due</th>
              <th className="px-3 py-3 font-medium whitespace-nowrap">Amount due</th>
              <th className="px-3 py-3 font-medium">Received</th>
              <th className="px-3 py-3 font-medium">Date</th>
              <th className="px-3 py-3 font-medium">Method</th>
              <th className="px-3 py-3 font-medium">Reference</th>
              <th className="px-3 py-3 font-medium">Status</th>
              {canRecord ? <th className="px-4 py-3 font-medium">Update</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <QuickRow key={row.instalmentId} row={row} canRecord={canRecord} today={today} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-3 p-3 lg:hidden">
        {rows.map((row) => (
          <QuickRow key={row.instalmentId} row={row} canRecord={canRecord} today={today} stacked />
        ))}
      </div>
    </div>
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
  const locked = !canRecord || row.planStatus === "CANCELLED";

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
    <div>
      <Link href={`/consultants/${row.consultantId}`} className="font-medium hover:underline">
        {row.consultantName}
      </Link>
      <p className="text-xs text-muted-foreground">
        {row.planLabel} · #{row.sequence}
      </p>
      <p className="text-xs text-muted-foreground">
        {row.phone} · {row.email}
      </p>
      <div className="mt-1">
        <VerificationBadge
          status={row.verificationStatus}
          verifier={row.verifiedByName}
          verifiedAt={row.verifiedAt}
          reason={row.rejectionReason}
        />
      </div>
      {row.proofs.length ? (
        <div className="mt-2">
          <ProofGallery proofs={row.proofs} />
        </div>
      ) : null}
    </div>
  );

  if (stacked) {
    return (
      <article className="rounded-xl border border-border p-3">
        <div className="flex items-start justify-between gap-3">
          {identity}
          <StatusBadge status={row.status} />
        </div>
        <p className="mt-2 text-sm">
          Due {row.dueDate} · <Money cents={row.amountDueCents} currency={row.currency} />
        </p>
        {locked ? (
          <p className="mt-2 text-xs text-muted-foreground">
            {row.planStatus === "CANCELLED" ? "Plan cancelled." : "Read only."} Received{" "}
            <Money cents={row.amountReceivedCents} currency={row.currency} />
          </p>
        ) : (
          <div className="mt-3 grid gap-2">
            <Input inputMode="decimal" aria-label="Amount received" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Amount received" />
            <Input type="date" aria-label="Date received" value={dateReceived} onChange={(event) => setDateReceived(event.target.value)} />
            <MethodSelect value={method} onChange={setMethod} />
            <Input aria-label="Reference" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Reference" />
            <ProofPicker
              compact
              existing={[]}
              pending={files}
              onAdd={(next) => setFiles((current) => [...current, ...next].slice(0, 8))}
              onRemovePending={(index) => setFiles((current) => current.filter((_, item) => item !== index))}
            />
            <div className="flex gap-2">
              <Button size="sm" disabled={pending} onClick={() => save(false)}>
                Save
              </Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => save(true)}>
                Mark paid
              </Button>
            </div>
          </div>
        )}
      </article>
    );
  }

  return (
    <tr className="border-t border-border align-top">
      <td className="min-w-56 px-4 py-3">{identity}</td>
      <td className="px-3 py-3 whitespace-nowrap">{row.dueDate}</td>
      <td className="px-3 py-3 whitespace-nowrap">
        <Money cents={row.amountDueCents} currency={row.currency} />
      </td>
      <td className="px-3 py-3">
        {locked ? (
          <Money cents={row.amountReceivedCents} currency={row.currency} />
        ) : (
          <Input className="w-28" inputMode="decimal" aria-label={`Amount received for ${row.consultantName}`} value={amount} onChange={(event) => setAmount(event.target.value)} />
        )}
      </td>
      <td className="px-3 py-3">
        {locked ? (
          row.dateReceived ?? "—"
        ) : (
          <Input className="w-36" type="date" aria-label={`Date received for ${row.consultantName}`} value={dateReceived} onChange={(event) => setDateReceived(event.target.value)} />
        )}
      </td>
      <td className="px-3 py-3">
        {locked ? row.method ?? "—" : <MethodSelect value={method} onChange={setMethod} />}
      </td>
      <td className="px-3 py-3">
        {locked ? (
          row.reference ?? "—"
        ) : (
          <Input className="w-32" aria-label={`Reference for ${row.consultantName}`} value={reference} onChange={(event) => setReference(event.target.value)} />
        )}
      </td>
      <td className="px-3 py-3">
        <StatusBadge status={row.status} />
        {row.planStatus === "CANCELLED" ? <p className="mt-1 text-xs text-muted-foreground">Cancelled plan</p> : null}
      </td>
      {canRecord ? (
        <td className="px-4 py-3">
          {locked ? null : (
            <div className="flex min-w-44 flex-col gap-2">
              <ProofPicker
                compact
                existing={[]}
                pending={files}
                onAdd={(next) => setFiles((current) => [...current, ...next].slice(0, 8))}
                onRemovePending={(index) => setFiles((current) => current.filter((_, item) => item !== index))}
              />
              <Button size="sm" disabled={pending} onClick={() => save(false)}>
                Save
              </Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => save(true)}>
                Mark paid
              </Button>
            </div>
          )}
        </td>
      ) : null}
    </tr>
  );
}

function MethodSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label="Payment method"
      className="h-10 w-36 rounded-lg border border-input bg-white px-2 text-sm"
    >
      <option value="">Method</option>
      {PAYMENT_METHODS.map((item) => (
        <option key={item} value={item}>
          {item}
        </option>
      ))}
    </select>
  );
}
