"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Currency } from "@prisma/client";
import { toast } from "sonner";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { FormField } from "@/components/form-field";
import { send } from "@/lib/client-api";
import { centsToInput, dollarsToCents, formatMoney } from "@/lib/money";
import { generateSchedule, ScheduleError } from "@/lib/schedule";
import { formatDisplayDate, isDateOnly } from "@/lib/dates";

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

  // Schedule vs plan total. Desktop: beside the heading; phones: under it, where it can wrap.
  // A <span>: the description slot already renders inside a <p>.
  function totalsLine(className: string) {
    if (sum === null) return null;
    return (
      <span className={cn("flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px]", className)}>
        <span className="text-muted-foreground">
          Schedule total{" "}
          <strong className="tabular font-semibold text-foreground">{formatMoney(sum, currency)}</strong>
        </span>
        {target !== null ? (
          <span className={cn("font-medium", mismatch ? "text-danger" : "text-success")}>
            Plan total <span className="tabular">{formatMoney(target, currency)}</span>
            {mismatch ? (
              <>
                {" · off by "}
                <span className="tabular">{formatMoney(Math.abs(target - sum), currency)}</span>
              </>
            ) : (
              " · matches"
            )}
          </span>
        ) : null}
      </span>
    );
  }

  return (
    // Side by side only from xl: beside the sidebar at lg the schedule column is too narrow for its table.
    <div className="grid items-start gap-x-8 gap-y-6 xl:grid-cols-[320px_minmax(0,1fr)]">
      <section className="grid gap-4 max-xl:max-w-2xl xl:sticky xl:top-6">
        <h2 className="text-sm leading-6 font-semibold text-foreground">
          Plan details<span className="sr-only"> for {consultantName}</span>
        </h2>
        <FormField label="Placement" htmlFor="label" hint="The client and role, so the team can tell plans apart.">
          <Input
            id="label"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            maxLength={160}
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
            <Input id="first" type="date" value={firstDate} onChange={(event) => setFirstDate(event.target.value)} className="tabular" />
          </FormField>
        </div>
        <div className="grid justify-items-start gap-1.5">
          <Button type="button" variant="outline" onClick={generate}>
            Generate even schedule
          </Button>
          <p className="text-xs leading-4 text-muted-foreground">
            Amounts are split evenly in cents. Any remainder lands on the last instalment. You can edit every row before saving.
          </p>
        </div>
        <FormField label="Notes" htmlFor="plan-notes" optional>
          <Textarea id="plan-notes" rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} />
        </FormField>
      </section>

      <div className="min-w-0">
        <DataTableShell
          title={
            <>
              Schedule
              {rows.length ? (
                <Badge variant="secondary" className="tabular">
                  {rows.length}
                </Badge>
              ) : null}
            </>
          }
          description={totalsLine("mt-0.5 sm:hidden")}
          actions={totalsLine("justify-end max-sm:hidden")}
        >
          {rows.length === 0 ? (
            <EmptyState
              bare
              title="No schedule yet"
              description="Enter the total, the number of months, and the first due date, then generate the schedule."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 tabular">#</TableHead>
                  <TableHead className="w-44 max-sm:w-auto">Due date</TableHead>
                  <TableHead className="w-40 text-right max-sm:w-auto">Amount ({currency})</TableHead>
                  {/* Phones: no preview column (the table would scroll sideways); amount errors show under the input. */}
                  <TableHead className="max-sm:hidden">Preview</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, index) => (
                  // Keyed by position: rows are never reordered here, and a key that includes the
                  // date would remount the row on every keystroke in its date input (losing focus).
                  <TableRow key={index}>
                    <TableCell className="tabular text-muted-foreground">{index + 1}</TableCell>
                    <TableCell className="py-1.5">
                      <Input
                        type="date"
                        value={row.dueDate}
                        aria-label={`Due date for instalment ${index + 1}`}
                        className="w-40 tabular max-sm:w-38"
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
                        className="ml-auto block w-32 text-right tabular max-sm:w-24"
                        onChange={(event) =>
                          setRows(rows.map((item, itemIndex) => (itemIndex === index ? { ...item, amount: event.target.value } : item)))
                        }
                      />
                      {parsedRows[index]?.error ? (
                        <div className="mt-0.5 max-w-24 text-right text-xs whitespace-normal text-danger sm:hidden">{parsedRows[index].error}</div>
                      ) : null}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "text-[13px] max-sm:hidden",
                        // An error wraps instead of widening the table past its container.
                        parsedRows[index]?.error ? "min-w-40 whitespace-normal text-danger" : "tabular text-muted-foreground",
                      )}
                    >
                      {/* The date can be mid-edit (year "0002" while typing), which formatDisplayDate rejects. */}
                      {parsedRows[index]?.amountCents === null
                        ? parsedRows[index]?.error
                        : row.dueDate && isDateOnly(row.dueDate)
                          ? formatDisplayDate(row.dueDate)
                          : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </DataTableShell>

        {error ? (
          <p
            className="mt-4 rounded-md border border-danger/15 bg-danger-soft px-3 py-2 text-[13px] text-danger"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          {mismatch ? (
            <Button type="button" variant="outline" onClick={fixLast}>
              Put remainder on last instalment
            </Button>
          ) : null}
          <Link href={`/consultants/${consultantId}`} className={buttonVariants({ variant: "outline" })}>
            Cancel
          </Link>
          <Button type="button" disabled={pending || !rows.length} onClick={save}>
            {pending ? "Saving…" : "Save payment plan"}
          </Button>
        </div>
      </div>
    </div>
  );
}
