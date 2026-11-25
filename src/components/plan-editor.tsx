"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Currency, PlanStatus } from "@prisma/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { send } from "@/lib/client-api";
import { centsToInput, dollarsToCents, formatMoney } from "@/lib/money";

type Row = {
  id: string;
  dueDate: string;
  amount: string;
  receivedCents: number;
};

export function PlanEditor({
  planId,
  currency,
  initial,
}: {
  planId: string;
  currency: Currency;
  initial: {
    label: string;
    notes: string | null;
    status: PlanStatus;
    rows: { id: string; dueDate: string; amountDueCents: number; amountReceivedCents: number }[];
  };
}) {
  const router = useRouter();
  const [label, setLabel] = useState(initial.label);
  const [notes, setNotes] = useState(initial.notes ?? "");
  const [status, setStatus] = useState<PlanStatus>(initial.status);
  const [rows, setRows] = useState<Row[]>(
    initial.rows.map((row) => ({
      id: row.id,
      dueDate: row.dueDate,
      amount: centsToInput(row.amountDueCents),
      receivedCents: row.amountReceivedCents,
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const parsed = rows.map((row) => {
    try {
      return dollarsToCents(row.amount);
    } catch {
      return null;
    }
  });
  const sum = parsed.every((value) => value !== null) ? parsed.reduce((total, value) => total + (value ?? 0), 0) : null;

  async function save() {
    if (parsed.some((value) => value === null)) {
      setError("Every instalment needs a valid amount.");
      return;
    }
    for (let index = 0; index < rows.length; index += 1) {
      if ((parsed[index] ?? 0) < rows[index].receivedCents) {
        setError(`Instalment ${index + 1} is below the amount already received.`);
        return;
      }
    }
    setPending(true);
    setError(null);
    try {
      await send(`/api/plans/${planId}`, "PATCH", {
        label,
        notes,
        status,
        instalments: rows.map((row, index) => ({
          id: row.id,
          dueDate: row.dueDate,
          amountCents: parsed[index],
        })),
      });
      toast.success("Plan updated");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the plan");
    } finally {
      setPending(false);
    }
  }

  async function removePlan() {
    if (!window.confirm("Delete this plan? This is only allowed when no money has been recorded.")) return;
    setPending(true);
    try {
      await send(`/api/plans/${planId}`, "DELETE");
      toast.success("Plan deleted");
      router.push(`/consultants`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the plan");
      setPending(false);
    }
  }

  return (
    <section className="rounded-2xl bg-card ring-1 ring-foreground/10">
      <div className="grid gap-4 border-b border-border p-5 md:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="edit-label">Placement</Label>
          <Input id="edit-label" value={label} onChange={(event) => setLabel(event.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="edit-status">Plan status</Label>
          <select
            id="edit-status"
            value={status}
            onChange={(event) => setStatus(event.target.value as PlanStatus)}
            className="h-10 rounded-lg border border-input bg-white px-2.5 text-sm"
          >
            <option value="ACTIVE">Active</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>
        <div className="grid gap-1.5 md:col-span-2">
          <Label htmlFor="edit-notes">Notes</Label>
          <Textarea id="edit-notes" rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs tracking-wide text-muted-foreground uppercase">
            <tr>
              <th className="px-5 py-2 font-medium">#</th>
              <th className="px-3 py-2 font-medium">Due date</th>
              <th className="px-3 py-2 font-medium">Amount due</th>
              <th className="px-5 py-2 font-medium">Already received</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.id} className="border-t border-border">
                <td className="px-5 py-2 tabular">{index + 1}</td>
                <td className="px-3 py-2">
                  <Input
                    type="date"
                    value={row.dueDate}
                    onChange={(event) =>
                      setRows(rows.map((item) => (item.id === row.id ? { ...item, dueDate: event.target.value } : item)))
                    }
                  />
                </td>
                <td className="px-3 py-2">
                  <Input
                    inputMode="decimal"
                    value={row.amount}
                    onChange={(event) =>
                      setRows(rows.map((item) => (item.id === row.id ? { ...item, amount: event.target.value } : item)))
                    }
                  />
                </td>
                <td className="px-5 py-2">{formatMoney(row.receivedCents, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-border px-5 py-4">
        <p className="text-sm text-muted-foreground">
          Plan total {sum !== null ? formatMoney(sum, currency) : "—"}. Changing a row updates the total.
        </p>
        <Button className="h-10" disabled={pending} onClick={save}>
          {pending ? "Saving…" : "Save schedule"}
        </Button>
        <Button variant="destructive" disabled={pending} onClick={removePlan}>
          Delete plan
        </Button>
        {error ? <p className="w-full text-sm text-rose-700">{error}</p> : null}
      </div>
    </section>
  );
}
