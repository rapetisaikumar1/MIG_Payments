"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Currency, VerificationStatus } from "@prisma/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ProofPicker, type ExistingProof } from "@/components/proof-picker";
import { StatusBadge } from "@/components/status-badge";
import { VerificationBadge } from "@/components/verification-badge";
import { send, uploadProofFiles } from "@/lib/client-api";
import { deriveInstalmentStatus } from "@/lib/instalment-status";
import { centsToInput, dollarsToCents, formatMoney } from "@/lib/money";
import { PAYMENT_METHODS } from "@/lib/validators";

export function PaymentDialog({
  currency,
  consultantName,
  today,
  instalment,
}: {
  currency: Currency;
  consultantName: string;
  today: string;
  instalment: {
    id: string;
    sequence: number;
    dueDate: string;
    amountDueCents: number;
    amountReceivedCents: number;
    dateReceived: string | null;
    method: string | null;
    reference: string | null;
    notes: string | null;
    verificationStatus: VerificationStatus;
    verifiedByName: string | null;
    verifiedAt: string | null;
    rejectionReason: string | null;
    proofs: ExistingProof[];
  };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(
    instalment.amountReceivedCents ? centsToInput(instalment.amountReceivedCents) : "",
  );
  const [dateReceived, setDateReceived] = useState(instalment.dateReceived ?? "");
  const [method, setMethod] = useState(instalment.method ?? "");
  const [reference, setReference] = useState(instalment.reference ?? "");
  const [notes, setNotes] = useState(instalment.notes ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  let previewCents: number | null = null;
  if (!amount.trim()) previewCents = 0;
  else {
    try {
      previewCents = dollarsToCents(amount);
    } catch {
      previewCents = null;
    }
  }
  const previewStatus =
    previewCents === null
      ? null
      : deriveInstalmentStatus({
          dueDate: instalment.dueDate,
          amountDueCents: instalment.amountDueCents,
          amountReceivedCents: previewCents,
          today,
        });

  async function save(markPaid = false) {
    setPending(true);
    setError(null);
    try {
      await send(`/api/instalments/${instalment.id}`, "PATCH", {
        amountReceived: markPaid ? centsToInput(instalment.amountDueCents) : amount || "0",
        dateReceived: markPaid ? dateReceived || today : dateReceived || null,
        method: method || null,
        reference: reference || null,
        notes: notes || null,
        markPaid,
      });
      if (files.length) await uploadProofFiles(instalment.id, files);
      toast.success(markPaid ? "Marked paid. Waiting for verification." : "Payment saved. Waiting for verification.");
      setFiles([]);
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the payment");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Update
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              Instalment {instalment.sequence} · {consultantName}
            </DialogTitle>
            <DialogDescription>
              Due {instalment.dueDate}. Amount due {formatMoney(instalment.amountDueCents, currency)}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor={`amount-${instalment.id}`}>Amount received ({currency})</Label>
              <Input
                id={`amount-${instalment.id}`}
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="0.00"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor={`date-${instalment.id}`}>Date received</Label>
                <Input
                  id={`date-${instalment.id}`}
                  type="date"
                  value={dateReceived}
                  onChange={(event) => setDateReceived(event.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={`method-${instalment.id}`}>Method</Label>
                <select
                  id={`method-${instalment.id}`}
                  value={method}
                  onChange={(event) => setMethod(event.target.value)}
                  className="h-10 rounded-lg border border-input bg-white px-2.5 text-sm"
                >
                  <option value="">Not set</option>
                  {PAYMENT_METHODS.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`ref-${instalment.id}`}>Reference</Label>
              <Input
                id={`ref-${instalment.id}`}
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                placeholder="Cheque or transfer reference"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`notes-${instalment.id}`}>Notes</Label>
              <Textarea id={`notes-${instalment.id}`} rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>Transaction screenshot</Label>
              <ProofPicker
                existing={instalment.proofs}
                pending={files}
                onAdd={(next) => setFiles((current) => [...current, ...next].slice(0, 8))}
                onRemovePending={(index) => setFiles((current) => current.filter((_, item) => item !== index))}
              />
              <p className="text-xs text-muted-foreground">
                PNG, JPG, WEBP, or PDF, up to 8 MB each. Click a thumbnail to open it.
                {instalment.verificationStatus === "CONFIRMED" || instalment.verificationStatus === "REJECTED"
                  ? " Saving changes sends this payment back to pending verification."
                  : " A manager confirms the receipt after you save."}
              </p>
            </div>
            <VerificationBadge
              status={instalment.verificationStatus}
              verifier={instalment.verifiedByName}
              verifiedAt={instalment.verifiedAt}
              reason={instalment.rejectionReason}
            />
            {previewStatus ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                Status after save <StatusBadge status={previewStatus} />
              </p>
            ) : (
              <p className="text-sm text-rose-700">Enter an amount with up to two decimal places.</p>
            )}
            {error ? <p className="text-sm text-rose-700">{error}</p> : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => save(true)}>
              Mark full amount paid
            </Button>
            <Button type="button" disabled={pending} onClick={() => save(false)}>
              {pending ? "Saving…" : "Save payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
