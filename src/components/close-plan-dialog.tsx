"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ClosureReason, Currency } from "@prisma/client";
import { toast } from "sonner";
import { Ban, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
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
import { Money } from "@/components/money";
import { send } from "@/lib/client-api";
import { CLOSURE_REASONS } from "@/lib/closure";

export function ClosePlanDialog({
  planId,
  label,
  currency,
  totalCents,
  confirmedCents,
  writtenOffCents,
  today,
}: {
  planId: string;
  label: string;
  currency: Currency;
  totalCents: number;
  confirmedCents: number;
  writtenOffCents: number;
  today: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ClosureReason | "">("");
  const [notes, setNotes] = useState("");
  const [closureDate, setClosureDate] = useState(today);
  const [pending, setPending] = useState(false);

  async function closePlan() {
    setPending(true);
    try {
      await send(`/api/plans/${planId}/close`, "POST", { reason, notes, closureDate });
      toast.success("Plan closed. The unpaid balance is written off.");
      setOpen(false);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not close the plan");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button variant="destructive-outline" size="sm" onClick={() => setOpen(true)}>
        <Ban />
        Close plan
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Close {label}</DialogTitle>
            <DialogDescription>
              Use this when the consultant stops paying before the plan is finished. Money already received stays on the record.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Reason" htmlFor={`reason-${planId}`}>
                <NativeSelect
                  id={`reason-${planId}`}
                  value={reason}
                  onChange={(event) => setReason(event.target.value as ClosureReason)}
                  className="w-full"
                  selectClassName="w-full"
                >
                  <option value="">Choose a reason</option>
                  {CLOSURE_REASONS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField label="Closure date" htmlFor={`date-${planId}`}>
                <Input
                  id={`date-${planId}`}
                  type="date"
                  max={today}
                  value={closureDate}
                  onChange={(event) => setClosureDate(event.target.value)}
                />
              </FormField>
            </div>
            <FormField label="Notes" htmlFor={`notes-${planId}`} hint="At least 3 characters. Explain what was agreed.">
              <Textarea id={`notes-${planId}`} rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </FormField>
            <div className="rounded-lg border border-border bg-muted/50">
              <dl className="grid gap-1.5 px-4 py-3 text-sm">
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-muted-foreground">Total</dt>
                  <dd><Money cents={totalCents} currency={currency} /></dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-muted-foreground">Confirmed paid</dt>
                  <dd><Money cents={confirmedCents} currency={currency} className="text-success" /></dd>
                </div>
                <div className="flex items-center justify-between gap-4 border-t border-border pt-1.5 font-semibold">
                  <dt>Written off</dt>
                  <dd><Money cents={writtenOffCents} currency={currency} className="text-danger" /></dd>
                </div>
              </dl>
              <p className="border-t border-border px-4 py-2.5 text-xs leading-relaxed text-muted-foreground">
                Unpaid and partial instalments become Waived/Closed. They leave the overdue report, this month’s list, and the verification queue.
              </p>
            </div>
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button
              variant="destructive"
              disabled={pending || !reason || notes.trim().length < 3 || !closureDate}
              onClick={closePlan}
            >
              {pending ? "Closing…" : "Close plan and write off the balance"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ReopenPlanDialog({ planId, label }: { planId: string; label: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);

  async function reopen() {
    setPending(true);
    try {
      await send(`/api/plans/${planId}/reopen`, "POST", { reason });
      toast.success("Plan reopened. Instalments use their payment status again.");
      setOpen(false);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not reopen the plan");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <RotateCcw />
        Reopen plan
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reopen {label}</DialogTitle>
            <DialogDescription>
              Waived instalments go back to pending, partial, paid, or missed based on what has been received.
            </DialogDescription>
          </DialogHeader>
          <FormField label="Reason" htmlFor={`reopen-${planId}`} hint="At least 3 characters.">
            <Textarea id={`reopen-${planId}`} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} />
          </FormField>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button disabled={pending || reason.trim().length < 3} onClick={reopen}>
              {pending ? "Reopening…" : "Reopen plan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
