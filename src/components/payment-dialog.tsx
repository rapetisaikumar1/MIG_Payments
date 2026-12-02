"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Currency, VerificationStatus } from "@prisma/client";
import { toast } from "sonner";
import { CircleAlert } from "lucide-react";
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
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/form-field";
import { ProofPicker, type ExistingProof } from "@/components/proof-picker";
import { StatusBadge } from "@/components/status-badge";
import { VerificationBadge } from "@/components/verification-badge";
import { send, uploadProofFiles } from "@/lib/client-api";
import { formatDisplayDate } from "@/lib/dates";
import { deriveInstalmentStatus } from "@/lib/instalment-status";
import { centsToInput, dollarsToCents, formatMoney } from "@/lib/money";

export function PaymentDialog({
  currency,
  consultantName,
  today,
  methods,
  instalment,
}: {
  currency: Currency;
  consultantName: string;
  today: string;
  /** Active payment method names, in display order. */
  methods: string[];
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
  // The last saved values. The form is reloaded from them each time the dialog opens: this
  // component stays mounted across router.refresh, so without it the form kept what was typed
  // before (an empty amount after "Mark full amount paid") and the next save cleared the payment.
  // They come from the save response first (the refresh can arrive later), then from the props
  // whenever the server values change (the refresh, or someone else's edit).
  const propValues = formValues(instalment);
  const [seen, setSeen] = useState(propValues);
  const [saved, setSaved] = useState(propValues);
  if (!sameValues(seen, propValues)) {
    setSeen(propValues);
    setSaved(propValues);
  }
  const [amount, setAmount] = useState(saved.amount);
  const [dateReceived, setDateReceived] = useState(saved.dateReceived);
  const [method, setMethod] = useState(saved.method);
  const [reference, setReference] = useState(saved.reference);
  const [notes, setNotes] = useState(saved.notes);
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
      const result = await send<SavedPayment>(`/api/instalments/${instalment.id}`, "PATCH", {
        amountReceived: markPaid ? centsToInput(instalment.amountDueCents) : amount || "0",
        dateReceived: markPaid ? dateReceived || today : dateReceived || null,
        method: method || null,
        reference: reference || null,
        notes: notes || null,
        markPaid,
      });
      setSaved(formValues(result));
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

  function openDialog() {
    setAmount(saved.amount);
    setDateReceived(saved.dateReceived);
    setMethod(saved.method);
    setReference(saved.reference);
    setNotes(saved.notes);
    setFiles([]);
    setError(null);
    setOpen(true);
  }

  const verificationNote =
    instalment.verificationStatus === "CONFIRMED" || instalment.verificationStatus === "REJECTED"
      ? " Saving changes sends this payment back to pending verification."
      : " A manager confirms the receipt after you save.";

  return (
    <>
      <Button variant="outline" size="sm" onClick={openDialog} aria-label={`Update instalment ${instalment.sequence}`}>
        Update
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              Instalment {instalment.sequence} · {consultantName}
            </DialogTitle>
            <DialogDescription>
              Due <span className="tabular">{formatDisplayDate(instalment.dueDate)}</span>. Amount due{" "}
              <span className="tabular font-medium text-foreground">{formatMoney(instalment.amountDueCents, currency)}</span>.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-x-4">
              <FormField label={`Amount received (${currency})`} htmlFor={`amount-${instalment.id}`}>
                <Input
                  id={`amount-${instalment.id}`}
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder="0.00"
                  className="tabular"
                  aria-invalid={previewStatus ? undefined : true}
                />
              </FormField>
              <FormField label="Date received" htmlFor={`date-${instalment.id}`}>
                <Input
                  id={`date-${instalment.id}`}
                  type="date"
                  value={dateReceived}
                  onChange={(event) => setDateReceived(event.target.value)}
                />
              </FormField>
              <FormField label="Method" htmlFor={`method-${instalment.id}`}>
                <NativeSelect
                  id={`method-${instalment.id}`}
                  value={method}
                  onChange={(event) => setMethod(event.target.value)}
                  className="w-full"
                  selectClassName="w-full"
                >
                  <option value="">Not set</option>
                  {methods.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                  {/* The saved method was turned off or renamed since: keep it selectable so it still shows and re-saves as is. */}
                  {saved.method && !methods.includes(saved.method) ? (
                    <option value={saved.method}>{saved.method} (off)</option>
                  ) : null}
                </NativeSelect>
              </FormField>
              <FormField label="Reference" htmlFor={`ref-${instalment.id}`}>
                <Input
                  id={`ref-${instalment.id}`}
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  maxLength={80}
                  placeholder="Cheque or transfer reference"
                />
              </FormField>
            </div>
            <FormField label="Notes" htmlFor={`notes-${instalment.id}`} optional>
              <Textarea id={`notes-${instalment.id}`} rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} />
            </FormField>
            <FormField
              label="Transaction screenshot"
              hint={`PNG, JPG, WEBP, or PDF, up to 8 MB each. Click a thumbnail to open it.${verificationNote}`}
            >
              <ProofPicker
                existing={instalment.proofs}
                pending={files}
                onAdd={(next) => setFiles((current) => [...current, ...next].slice(0, 8))}
                onRemovePending={(index) => setFiles((current) => current.filter((_, item) => item !== index))}
              />
            </FormField>
            <dl className="divide-y divide-border rounded-md border border-border bg-muted/40 text-[13px] leading-5">
              {instalment.verificationStatus !== "NONE" ? (
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-3 py-2">
                  <dt className="text-muted-foreground">Verification</dt>
                  <dd className="text-right [&>span]:items-end">
                    <VerificationBadge
                      status={instalment.verificationStatus}
                      verifier={instalment.verifiedByName}
                      verifiedAt={instalment.verifiedAt}
                      reason={instalment.rejectionReason}
                    />
                  </dd>
                </div>
              ) : null}
              {previewStatus ? (
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2">
                  <dt className="text-muted-foreground">Status after save</dt>
                  <dd>
                    <StatusBadge status={previewStatus} />
                  </dd>
                </div>
              ) : (
                <div className="px-3 py-2">
                  <p className="flex items-center gap-1.5 text-danger" role="alert">
                    <CircleAlert aria-hidden className="size-3.5 shrink-0" />
                    Enter an amount with up to two decimal places.
                  </p>
                </div>
              )}
            </dl>
            {error ? (
              <p
                className="rounded-md border border-danger/15 bg-danger-soft px-3 py-2 text-[13px] text-danger"
                role="alert"
              >
                {error}
              </p>
            ) : null}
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

type SavedPayment = {
  amountReceivedCents: number;
  dateReceived: string | null;
  method: string | null;
  reference: string | null;
  notes: string | null;
};

function formValues(row: SavedPayment) {
  return {
    amount: row.amountReceivedCents ? centsToInput(row.amountReceivedCents) : "",
    dateReceived: row.dateReceived ?? "",
    method: row.method ?? "",
    reference: row.reference ?? "",
    notes: row.notes ?? "",
  };
}

function sameValues(a: ReturnType<typeof formValues>, b: ReturnType<typeof formValues>) {
  return (
    a.amount === b.amount &&
    a.dateReceived === b.dateReceived &&
    a.method === b.method &&
    a.reference === b.reference &&
    a.notes === b.notes
  );
}
