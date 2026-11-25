"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ClosureReason, Currency } from "@prisma/client";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
      <Button variant="outline" className="h-10" onClick={() => setOpen(true)}>
        Close plan
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Close {label}</DialogTitle>
            <DialogDescription>
              Use this when the consultant stops paying before the plan is finished. Money already received stays on the record.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 text-sm">
            <div className="grid gap-1.5">
              <Label htmlFor={`reason-${planId}`}>Reason</Label>
              <select
                id={`reason-${planId}`}
                value={reason}
                onChange={(event) => setReason(event.target.value as ClosureReason)}
                className="h-10 rounded-lg border border-input bg-white px-2.5"
              >
                <option value="">Choose a reason</option>
                {CLOSURE_REASONS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`date-${planId}`}>Closure date</Label>
              <input
                id={`date-${planId}`}
                type="date"
                max={today}
                value={closureDate}
                onChange={(event) => setClosureDate(event.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-2.5"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`notes-${planId}`}>Notes</Label>
              <Textarea id={`notes-${planId}`} rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </div>
            <div className="rounded-xl bg-muted/70 px-3 py-3">
              <p>Total <Money cents={totalCents} currency={currency} /></p>
              <p>Confirmed paid <Money cents={confirmedCents} currency={currency} /></p>
              <p className="font-medium">
                Written off <Money cents={writtenOffCents} currency={currency} />
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Unpaid and partial instalments become Waived/Closed. They leave the overdue report, this month’s list, and the verification queue.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button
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
      <Button variant="outline" className="h-10" onClick={() => setOpen(true)}>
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
          <div className="grid gap-1.5">
            <Label htmlFor={`reopen-${planId}`}>Reason</Label>
            <Textarea id={`reopen-${planId}`} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} />
          </div>
          <DialogFooter>
            <Button disabled={pending || reason.trim().length < 3} onClick={reopen}>
              {pending ? "Reopening…" : "Reopen plan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
