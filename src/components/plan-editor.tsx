"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Currency, PlanStatus } from "@prisma/client";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell } from "@/components/data-table-shell";
import { FormField } from "@/components/form-field";
import { cn } from "cn";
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
  consultantId,
  currency,
  canDelete,
  initial,
}: {
  planId: string;
  consultantId: string;
  currency: Currency;
  canDelete: boolean;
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
      const saved = await send<{
        status: PlanStatus;
        instalments: { id: string; dueDate: string; amountDueCents: number; amountReceivedCents: number }[];
      }>(`/api/plans/${planId}`, "PATCH", {
        label,
        notes,
        status,
        instalments: rows.map((row, index) => ({
          id: row.id,
          dueDate: row.dueDate,
          amountCents: parsed[index],
        })),
      });
      // The server re-sorts instalments by due date and derives the plan status, so show
      // what was saved rather than the rows as typed.
      setStatus(saved.status);
      setRows(
        saved.instalments.map((row) => ({
          id: row.id,
          dueDate: row.dueDate,
          amount: centsToInput(row.amountDueCents),
          receivedCents: row.amountReceivedCents,
        })),
      );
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
      router.push(`/consultants/${consultantId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the plan");
      setPending(false);
    }
  }

  return (
    <div className="grid max-w-3xl gap-8">
      <section className="grid gap-4">
        <h2 className="text-sm leading-6 font-semibold text-foreground">Plan details</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <FormField label="Placement" htmlFor="edit-label">
            <Input id="edit-label" value={label} onChange={(event) => setLabel(event.target.value)} maxLength={160} />
          </FormField>
          <FormField label="Plan status" htmlFor="edit-status">
            <NativeSelect
              id="edit-status"
              value={status}
              onChange={(event) => setStatus(event.target.value as PlanStatus)}
              className="w-full"
              selectClassName="w-full"
            >
              <option value="ACTIVE">Active</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </NativeSelect>
          </FormField>
          <FormField label="Notes" htmlFor="edit-notes" optional className="md:col-span-2">
            <Textarea id="edit-notes" rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} />
          </FormField>
        </div>
      </section>

      <div className="min-w-0">
        <DataTableShell
          title={
            <>
              Instalments
              <Badge variant="secondary" className="tabular">
                {rows.length}
              </Badge>
            </>
          }
          actions={
            <p className="text-[13px] text-muted-foreground">
              Plan total{" "}
              <strong className="tabular font-semibold text-foreground">{sum !== null ? formatMoney(sum, currency) : "—"}</strong>
            </p>
          }
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 tabular">#</TableHead>
                <TableHead className="w-44 max-sm:w-auto">Due date</TableHead>
                <TableHead className="w-44 text-right max-sm:w-auto">Amount due ({currency})</TableHead>
                {/* Phones: the received amount moves under the amount input so the table fits without scrolling. */}
                <TableHead className="text-right max-sm:hidden">Already received</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row, index) => (
                <TableRow key={row.id}>
                  <TableCell className="tabular text-muted-foreground">{index + 1}</TableCell>
                  <TableCell className="py-1.5">
                    <Input
                      type="date"
                      value={row.dueDate}
                      aria-label={`Due date for instalment ${index + 1}`}
                      className="w-40 tabular max-sm:w-38"
                      onChange={(event) =>
                        setRows(rows.map((item) => (item.id === row.id ? { ...item, dueDate: event.target.value } : item)))
                      }
                    />
                  </TableCell>
                  <TableCell className="py-1.5">
                    <Input
                      inputMode="decimal"
                      value={row.amount}
                      aria-label={`Amount due for instalment ${index + 1}`}
                      aria-invalid={parsed[index] === null ? true : undefined}
                      className="ml-auto block w-32 text-right tabular max-sm:w-24"
                      onChange={(event) =>
                        setRows(rows.map((item) => (item.id === row.id ? { ...item, amount: event.target.value } : item)))
                      }
                    />
                    {row.receivedCents ? (
                      <div className="mt-0.5 text-right text-xs text-muted-foreground tabular sm:hidden">
                        {formatMoney(row.receivedCents, currency)} received
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell
                    className={cn("text-right tabular max-sm:hidden", !row.receivedCents && "text-muted-foreground")}
                  >
                    {formatMoney(row.receivedCents, currency)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </DataTableShell>

        {error ? (
          <p
            className="mt-4 rounded-md border border-danger/15 bg-danger-soft px-3 py-2 text-[13px] text-danger"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          {canDelete ? (
            <Button variant="destructive-outline" disabled={pending} onClick={removePlan}>
              <Trash2 />
              Delete plan
            </Button>
          ) : (
            <span />
          )}
          <Button disabled={pending} onClick={save}>
            {pending ? "Saving…" : "Save schedule"}
          </Button>
        </div>
      </div>
    </div>
  );
}
