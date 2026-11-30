"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { Currency } from "@prisma/client";
import { toast } from "sonner";
import { CalendarRange, Wand2 } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { FormField } from "@/components/form-field";
import { send } from "@/lib/client-api";
import { centsToInput, dollarsToCents, formatMoney } from "@/lib/money";
import { generateSchedule, ScheduleError } from "@/lib/schedule";
import { formatDisplayDate } from "@/lib/dates";

type Row = { dueDate: string; amount: string };

export function PlanBuilder({
  consultantId,
  consultantName,
  currency,
  suggestedDate,
}: {
  consultantId: string;
  consultantName: string;
  currency: Currency;
  suggestedDate: string;
}) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [notes, setNotes] = useState("");
  const [total, setTotal] = useState("");
  const [months, setMonths] = useState("6");
  const [firstDate, setFirstDate] = useState(suggestedDate);
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const parsedRows = useMemo(() => {
    return rows.map((row) => {
      try {
        return { dueDate: row.dueDate, amountCents: dollarsToCents(row.amount), error: null as string | null };
      } catch (err) {
        return {
          dueDate: row.dueDate,
          amountCents: null,
          error: err instanceof Error ? err.message : "Invalid amount",
        };
      }
    });
  }, [rows]);

  const sum = parsedRows.every((row) => row.amountCents !== null)
    ? parsedRows.reduce((totalCents, row) => totalCents + (row.amountCents ?? 0), 0)
    : null;

  let target: number | null = null;
  let targetError: string | null = null;
  if (total.trim()) {
    try {
      target = dollarsToCents(total);
    } catch (err) {
      targetError = err instanceof Error ? err.message : "Invalid total";
    }
  }
  const mismatch = sum !== null && target !== null && sum !== target;

  function generate() {
    try {
      const cents = dollarsToCents(total);
      const count = Number(months);
      if (!Number.isInteger(count)) throw new ScheduleError("Number of months must be a whole number");
      const schedule = generateSchedule(cents, count, firstDate);
      setRows(schedule.map((row) => ({ dueDate: row.dueDate, amount: centsToInput(row.amountCents) })));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not build the schedule");
    }
  }

  function fixLast() {
    if (target === null || !rows.length) return;
    const others = parsedRows.slice(0, -1);
    if (others.some((row) => row.amountCents === null)) {
      setError("Fix the amounts above the last row first.");
      return;
    }
    const used = others.reduce((totalCents, row) => totalCents + (row.amountCents ?? 0), 0);
    const last = target - used;
    if (last < 1) {
      setError("The earlier instalments already add up to more than the plan total.");
      return;
    }
    setRows(rows.map((row, index) => (index === rows.length - 1 ? { ...row, amount: centsToInput(last) } : row)));
    setError(null);
  }

  async function save() {
    setError(null);
    if (!label.trim()) {
      setError("Name the placement, for example the client and role.");
      return;
    }
    if (!rows.length) {
      setError("Generate a schedule before saving.");
      return;
    }
    if (parsedRows.some((row) => row.amountCents === null)) {
      setError("Every row needs a valid amount.");
      return;
    }
    if (mismatch) {
      setError("The schedule does not add up to the plan total. Put the remainder on the last instalment, or edit the rows.");
      return;
    }
    setPending(true);
    try {
      await send(`/api/consultants/${consultantId}/plans`, "POST", {
        label,
        notes,
        instalments: parsedRows.map((row) => ({ dueDate: row.dueDate, amountCents: row.amountCents })),
      });
      toast.success("Payment plan saved");
      router.push(`/consultants/${consultantId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the plan");
      setPending(false);
    }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
      <section className="rounded-lg border border-border bg-card shadow-xs lg:sticky lg:top-6">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-[15px] leading-snug font-semibold text-foreground">Plan details</h2>
          <p className="mt-0.5 truncate text-[13px] text-muted-foreground">Plan for {consultantName}</p>
        </div>
        <div className="grid gap-4 p-4">
          <FormField label="Placement" htmlFor="label" hint="The client and role, so the team can tell plans apart.">
            <Input
              id="label"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="Northwind Logistics — analyst"
            />
          </FormField>
          <FormField label={`Total to repay (${currency})`} htmlFor="total" error={targetError}>
            <Input
              id="total"
              inputMode="decimal"
              value={total}
              onChange={(event) => setTotal(event.target.value)}
              placeholder="18000.00"
              className="tabular"
              aria-invalid={targetError ? true : undefined}
            />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Months" htmlFor="months">
              <Input id="months" inputMode="numeric" value={months} onChange={(event) => setMonths(event.target.value)} className="tabular" />
            </FormField>
            <FormField label="First payment" htmlFor="first">
              <Input id="first" type="date" value={firstDate} onChange={(event) => setFirstDate(event.target.value)} />
            </FormField>
          </div>
          <div className="grid gap-1.5">
            <Button type="button" variant="outline" onClick={generate}>
              <Wand2 />
              Generate even schedule
            </Button>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Amounts are split evenly in cents. Any remainder lands on the last instalment. You can edit every row before saving.
            </p>
          </div>
          <FormField label="Notes" htmlFor="plan-notes" optional>
            <Textarea id="plan-notes" rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} />
          </FormField>
        </div>
      </section>

      <DataTableShell
        title="Schedule"
        description={rows.length ? `${rows.length} instalments` : "Generate a schedule to edit the dates and amounts."}
        actions={
          sum !== null ? (
            <div className="text-right text-[13px]">
              <p className="text-muted-foreground">
                Schedule total{" "}
                <strong className="tabular font-semibold text-foreground">{formatMoney(sum, currency)}</strong>
              </p>
              {target !== null ? (
                <p className={cn("mt-0.5 font-medium", mismatch ? "text-danger" : "text-success")}>
                  Plan total <span className="tabular">{formatMoney(target, currency)}</span>
                  {mismatch ? ` · off by ${formatMoney(Math.abs(target - sum), currency)}` : " · matches"}
                </p>
              ) : null}
            </div>
          ) : null
        }
        footer={
          <div className="flex w-full flex-col gap-3">
            {error ? (
              <p
                className="rounded-md border border-danger/20 bg-danger-soft px-3 py-2.5 text-[13px] text-danger"
                role="alert"
              >
                {error}
              </p>
            ) : null}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              {mismatch ? (
                <Button type="button" variant="outline" onClick={fixLast}>
                  Put remainder on last instalment
                </Button>
              ) : null}
              <Button type="button" disabled={pending || !rows.length} onClick={save}>
                {pending ? "Saving…" : "Save payment plan"}
              </Button>
            </div>
          </div>
        }
      >
        {rows.length === 0 ? (
          <EmptyState
            bare
            icon={CalendarRange}
            title="No schedule yet"
            description="Enter the total, the number of months, and the first due date, then generate the schedule."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">#</TableHead>
                <TableHead className="w-48">Due date</TableHead>
                <TableHead className="w-44 text-right">Amount ({currency})</TableHead>
                <TableHead>Preview</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row, index) => (
                <TableRow key={`${row.dueDate}-${index}`}>
                  <TableCell className="tabular text-muted-foreground">{index + 1}</TableCell>
                  <TableCell className="py-1.5">
                    <Input
                      type="date"
                      value={row.dueDate}
                      aria-label={`Due date for instalment ${index + 1}`}
                      className="h-8 w-40"
                      onChange={(event) =>
                        setRows(rows.map((item, itemIndex) => (itemIndex === index ? { ...item, dueDate: event.target.value } : item)))
                      }
                    />
                  </TableCell>
                  <TableCell className="py-1.5">
                    <Input
                      inputMode="decimal"
                      value={row.amount}
                      aria-label={`Amount for instalment ${index + 1}`}
                      aria-invalid={parsedRows[index]?.error ? true : undefined}
                      className="ml-auto h-8 w-36 text-right tabular"
                      onChange={(event) =>
                        setRows(rows.map((item, itemIndex) => (itemIndex === index ? { ...item, amount: event.target.value } : item)))
                      }
                    />
                  </TableCell>
                  <TableCell
                    className={cn("text-[13px]", parsedRows[index]?.error ? "text-danger" : "text-muted-foreground")}
                  >
                    {parsedRows[index]?.amountCents !== null && row.dueDate
                      ? formatDisplayDate(row.dueDate)
                      : parsedRows[index]?.error}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </DataTableShell>
    </div>
  );
}
