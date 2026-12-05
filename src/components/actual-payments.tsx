"use client";

import { useEffect, useRef, useState } from "react";
import { Pencil, Plus, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  MAX_ACTUAL_PAYMENTS,
  actualAmountProblem,
  formatActualPayment,
  groupActualAmount,
  normalizeActualAmount,
  type CurrencyChoice,
  type SavedActualPayment,
} from "@/lib/actual-payments-client";
import { dollarsToCents } from "@/lib/money";

/*
 * "Actual payment" entries: any number of { method, currency, paid amount } rows recorded against an
 * instalment for reference (INR 50,000.00 by bank transfer + CAD 300.00 in cash against a USD 1,000.00
 * instalment). They are never summed, converted or used in a total or status; each entry stands alone.
 */

/** One editable entry. `key` is stable for React; `id` is the saved entry's id (absent for new rows). */
export type ActualPaymentDraft = {
  key: string;
  id?: string;
  /** Payment method name; "" until one is chosen (and on saved entries that never had one). */
  method: string;
  currency: string;
  amount: string;
  /** The saved entry's method, kept selectable (as "Name (off)") if it has been turned off or renamed since. */
  savedMethod?: string;
  /** The saved entry's currency, kept selectable (as "XYZ (off)") if it has been turned off since. */
  savedCurrency?: string;
};

let nextKey = 0;
function newKey() {
  nextKey += 1;
  return `new-${nextKey}`;
}

function blankDraft(): ActualPaymentDraft {
  return { key: newKey(), method: "", currency: "", amount: "" };
}

function isBlank(draft: ActualPaymentDraft) {
  return !draft.method && !draft.currency && !draft.amount.trim();
}

/** Account, Currency and Amount are all required on every entry (older entries included). */
function needsMethod(draft: ActualPaymentDraft) {
  return !draft.method;
}

/** Editable rows from the saved entries (amounts shown grouped: "50,000.00"). */
export function toDrafts(saved: SavedActualPayment[]): ActualPaymentDraft[] {
  return saved.map((entry) => ({
    key: entry.id,
    id: entry.id,
    method: entry.method ?? "",
    currency: entry.currency,
    amount: groupActualAmount(entry.amount),
    ...(entry.method ? { savedMethod: entry.method } : {}),
    savedCurrency: entry.currency,
  }));
}

/** The PUT body's entries, in order. Fully blank rows are dropped; amounts are sent ungrouped ("50000.00"). */
export function draftsPayload(
  drafts: ActualPaymentDraft[],
): { id?: string; method: string | null; currency: string; amount: string }[] {
  return drafts
    .filter((draft) => !isBlank(draft))
    .map((draft) => ({
      ...(draft.id ? { id: draft.id } : {}),
      method: draft.method || null,
      currency: draft.currency,
      amount: normalizeActualAmount(draft.amount) ?? draft.amount.trim(),
    }));
}

/** True when saving would change the entries (method, currency or amount, in order). Fully blank rows don't count. */
export function draftsChanged(drafts: ActualPaymentDraft[], saved: SavedActualPayment[]): boolean {
  const next = draftsPayload(drafts);
  if (next.length !== saved.length) return true;
  return next.some((entry, index) => {
    const before = saved[index];
    return (
      entry.method !== (before.method || null) ||
      entry.currency !== before.currency ||
      entry.amount !== (normalizeActualAmount(before.amount) ?? before.amount)
    );
  });
}

/** What's wrong with the entries before anything is sent, or null when they can be saved. */
export function draftsError(drafts: ActualPaymentDraft[]): string | null {
  const filled = drafts.filter((draft) => !isBlank(draft));
  if (filled.length > MAX_ACTUAL_PAYMENTS) return `Add up to ${MAX_ACTUAL_PAYMENTS} actual payments.`;
  for (const draft of filled) {
    if (needsMethod(draft)) return "Choose an account for each actual payment.";
    if (!draft.currency) return `The account "${draft.method}" has no currency. Set one on the Accounts page.`;
    if (!draft.amount.trim()) return `Enter the paid amount for the ${draft.currency} actual payment.`;
    const problem = actualAmountProblem(draft.amount);
    if (problem) return `The ${draft.currency} actual payment amount ${problem}.`;
  }
  return null;
}

/**
 * The received amount a save would store, in the instalment's cents: the amount due for "Mark paid",
 * otherwise the typed amount (blank = 0). Null when the typed amount can't be read (the server reports it).
 */
export function resultingReceivedCents(amount: string, markPaid: boolean, amountDueCents: number): number | null {
  if (markPaid) return amountDueCents;
  if (!amount.trim()) return 0;
  try {
    return dollarsToCents(amount);
  } catch {
    return null;
  }
}

/**
 * The rule between the received amount and the actual payment entries (the server enforces the same):
 * money received needs at least one entry, and entries need money received. The amounts themselves are
 * never compared or converted. Null when the save may go ahead (or the received amount can't be read).
 */
export function receivedRuleError(receivedCents: number | null, drafts: ActualPaymentDraft[]): string | null {
  if (receivedCents === null) return null;
  const hasEntries = draftsPayload(drafts).length > 0;
  if (receivedCents > 0 && !hasEntries) return ACTUAL_PAYMENT_REQUIRED;
  if (receivedCents <= 0 && hasEntries) return RECEIVED_AMOUNT_REQUIRED;
  return null;
}

export const ACTUAL_PAYMENT_REQUIRED = "Add at least one actual payment for the received amount.";
export const RECEIVED_AMOUNT_REQUIRED = "Enter a received amount above zero before adding actual payments.";

/** An amount the user has typed that can't be saved as is (blank is fine). */
function amountInvalid(value: string) {
  return !!value.trim() && actualAmountProblem(value) !== null;
}

/**
 * Controlled editor for an instalment's actual payment entries (dialog, stacked lists, the This
 * month cell's popover). Each row: [Account select] [Currency select] [Amount] [remove ×]; "+ Add"
 * below adds a row. 32px controls filling the width; a blank row ready to type into when there are none.
 */
export function ActualPaymentsEditor({
  value,
  onChange,
  methods,
  accountCurrencies,
  disabled = false,
  idPrefix,
  labelFor,
  showErrors = false,
  className,
}: {
  value: ActualPaymentDraft[];
  onChange: (value: ActualPaymentDraft[]) => void;
  /** Active account (payment method) names, in display order. */
  methods: string[];
  /** Account name → its currency code: picking an account fills in an empty Currency with it. */
  accountCurrencies?: Record<string, string>;
  /** Active currencies (kept for callers; the Currency field shows the account's currency). */
  currencies: CurrencyChoice[];
  disabled?: boolean;
  /**
   * Unique per editor on the page; control ids are `${idPrefix}-method-${n}`, `${idPrefix}-currency-${n}`
   * and `${idPrefix}-amount-${n}` (n from 1).
   */
  idPrefix: string;
  /** Appended to the accessible names, e.g. a consultant's name in a table of many rows. */
  labelFor?: string;
  /** Also mark half-filled rows (e.g. an amount without a method or currency): set once a save was refused. */
  showErrors?: boolean;
  className?: string;
}) {
  // Without entries the full editor shows one blank row to type into; it becomes real once edited.
  // (Its key is reused if every row is removed again; it is never shown next to real rows.)
  const [placeholder] = useState(blankDraft);
  const showingPlaceholder = !value.length;
  const rows = showingPlaceholder ? [placeholder] : value;

  // Focus follows the user's action: a new row's method after "+", the add button after removing.
  const focusTarget = useRef<string | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!focusTarget.current) return;
    const target = focusTarget.current === "add" ? addRef.current : document.getElementById(focusTarget.current);
    focusTarget.current = null;
    target?.focus();
  });

  const suffix = labelFor ? ` for ${labelFor}` : "";
  const full = value.length >= MAX_ACTUAL_PAYMENTS;
  const activeMethods = new Set(methods);

  function update(index: number, patch: Partial<ActualPaymentDraft>) {
    if (showingPlaceholder) {
      onChange([{ ...placeholder, ...patch }]);
      return;
    }
    onChange(value.map((draft, item) => (item === index ? { ...draft, ...patch } : draft)));
  }

  /**
   * Choosing an account sets the row's Currency to the account's currency (the Currency field is
   * read-only). An entry's own saved account that is no longer configured keeps its saved currency.
   */
  function chooseAccount(index: number, draft: ActualPaymentDraft, method: string) {
    const accountCurrency = method ? accountCurrencies?.[method] : undefined;
    const currency = accountCurrency ?? (method && method === draft.savedMethod ? (draft.savedCurrency ?? "") : "");
    update(index, { method, currency });
  }

  function add() {
    const draft = blankDraft();
    const next = showingPlaceholder ? [placeholder, draft] : [...value, draft];
    focusTarget.current = `${idPrefix}-method-${next.length}`;
    onChange(next);
  }

  function remove(index: number) {
    if (showingPlaceholder) return;
    focusTarget.current = "add";
    onChange(value.filter((_, item) => item !== index));
  }

  return (
    <div data-slot="actual-payments-editor" className={cn("grid gap-2 max-sm:gap-3", className)}>
      {rows.map((draft, index) => {
        const n = index + 1;
        // A turned-off account stays selectable for the entry that already uses it.
        const extraMethods = [draft.savedMethod, draft.method].filter(
          (name, item, list): name is string => !!name && !activeMethods.has(name) && list.indexOf(name) === item,
        );
        const started = !!draft.currency || !!draft.amount.trim();
        // One line: [Account] [Currency] [Amount] [×]. Phones (no room for all four at 16px text) wrap
        // each entry onto two lines: [Account ×] above [Currency Amount].
        return (
          <div
            key={draft.key}
            data-slot="actual-payment-row"
            className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.2fr)_1.75rem] items-center gap-2 max-sm:grid-cols-[6rem_minmax(0,1fr)_2.25rem] max-sm:gap-y-1.5"
          >
            <NativeSelect
              id={`${idPrefix}-method-${n}`}
              aria-label={`Actual payment ${n} account${suffix}`}
              value={draft.method}
              disabled={disabled}
              aria-invalid={showErrors && started && needsMethod(draft) ? true : undefined}
              onChange={(event) => chooseAccount(index, draft, event.target.value)}
              title={draft.method || undefined}
              className="w-full max-sm:col-span-2"
              selectClassName="w-full"
            >
              <option value="">Account</option>
              {methods.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              {extraMethods.map((name) => (
                <option key={name} value={name}>
                  {name} (off)
                </option>
              ))}
            </NativeSelect>
            {/* Read-only: the currency comes from the chosen account. */}
            <Input
              id={`${idPrefix}-currency-${n}`}
              aria-label={`Actual payment ${n} currency${suffix}`}
              value={draft.currency}
              placeholder="Currency"
              readOnly
              tabIndex={-1}
              title={draft.currency ? `${draft.currency} (from the account)` : "Set by the account"}
              aria-invalid={showErrors && !draft.currency && (!!draft.method || !!draft.amount.trim()) ? true : undefined}
              className="w-full cursor-default bg-muted text-foreground tabular focus-visible:ring-0"
            />
            <Input
              id={`${idPrefix}-amount-${n}`}
              inputMode="decimal"
              autoComplete="off"
              aria-label={`Actual payment ${n} paid amount${suffix}`}
              placeholder="Amount"
              value={draft.amount}
              disabled={disabled}
              aria-invalid={
                amountInvalid(draft.amount) || (showErrors && (!!draft.method || !!draft.currency) && !draft.amount.trim())
                  ? true
                  : undefined
              }
              onChange={(event) => update(index, { amount: event.target.value })}
              onBlur={() => {
                // Tidy a valid amount on the way out ("50000" → "50,000.00"); leave anything else for the error.
                const tidy = draft.amount.trim() && !amountInvalid(draft.amount) ? groupActualAmount(draft.amount) : draft.amount;
                if (tidy !== draft.amount) update(index, { amount: tidy });
              }}
              className="text-right tabular max-sm:col-span-2"
            />
            {showingPlaceholder ? (
              <span aria-hidden className="max-sm:col-start-3 max-sm:row-start-1" />
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                // Phones: a 36px target, level with the method.
                className="max-sm:col-start-3 max-sm:row-start-1 max-sm:size-9"
                disabled={disabled}
                onClick={() => remove(index)}
                aria-label={`Remove entry ${n}${suffix}`}
                title="Remove entry"
                data-slot="actual-payment-remove"
              >
                <X />
              </Button>
            )}
          </div>
        );
      })}
      <div>
        <Button
          ref={addRef}
          type="button"
          variant="ghost"
          size="xs"
          disabled={disabled || full}
          onClick={add}
          aria-label={`Add actual payment${suffix}`}
          aria-describedby={full ? `${idPrefix}-full` : undefined}
          data-slot="actual-payment-add"
          className="-ml-2 text-muted-foreground hover:text-foreground max-sm:h-8"
        >
          <Plus />
          Add
        </Button>
        {full ? (
          <span id={`${idPrefix}-full`} className="ml-1 text-xs text-muted-foreground">
            Up to {MAX_ACTUAL_PAYMENTS} actual payments.
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** Entries in a dense cell: three, or two and "+N more". */
const CELL_LINES = 3;

/** One entry: `text` is the amount ("INR 50,000.00"), `method` its payment method, if any. */
type SummaryLine = { key: string; text: string; method?: string | null; invalid?: boolean };

function lineTitle(line: SummaryLine) {
  return line.method ? `${line.text} · ${line.method}` : line.text;
}

/**
 * Entry lines, one entry each; past `limit` entries, the last line becomes "+N more" (the rest in its tooltip).
 * Dense (with `limit`): the amount on one line, the method muted and smaller beneath it, both cut short
 * with the whole entry in the tooltip. Otherwise one line per entry: "INR 50,000.00 · Bank transfer".
 */
function SummaryLines({ lines, limit, className }: { lines: SummaryLine[]; limit?: number; className?: string }) {
  const shown = limit && lines.length > limit ? lines.slice(0, limit - 1) : lines;
  const hidden = lines.slice(shown.length);
  return (
    <ul data-slot="actual-payments-list" className={cn("grid", limit ? "gap-1" : "gap-0.5", className)}>
      {shown.map((line) =>
        limit ? (
          <li key={line.key} title={lineTitle(line)} className="min-w-0" data-slot="actual-payment-line">
            <p className={cn("truncate leading-4 whitespace-nowrap tabular", line.invalid && "text-danger")}>{line.text}</p>
            {line.method ? (
              <p className="truncate text-[11px] leading-3.5 whitespace-nowrap text-muted-foreground" data-slot="actual-payment-method">
                {line.method}
              </p>
            ) : null}
          </li>
        ) : (
          <li key={line.key} className={cn("whitespace-nowrap", line.invalid && "text-danger")} data-slot="actual-payment-line">
            <span className="tabular">{line.text}</span>
            {line.method ? (
              <span className="text-muted-foreground" data-slot="actual-payment-method">
                {" "}
                · {line.method}
              </span>
            ) : null}
          </li>
        ),
      )}
      {hidden.length ? (
        <li className="leading-4 text-muted-foreground" title={hidden.map(lineTitle).join("\n")}>
          +{hidden.length} more
        </li>
      ) : null}
    </ul>
  );
}

/**
 * Saved entries, read only: one per line ("INR 50,000.00 · Bank transfer"), or "—" when there are none.
 * Never totalled. `limit`: at most that many entries, the last one "+N more" when there are more, each
 * entry's method on a smaller muted line beneath its amount (dense table cells).
 */
export function ActualPaymentsList({
  entries,
  limit,
  className,
}: {
  entries: { currency: string; amount: string; method?: string | null }[];
  limit?: number;
  className?: string;
}) {
  if (!entries.length) {
    return <span className={cn("text-muted-foreground", className)}>—</span>;
  }
  return (
    <SummaryLines
      lines={entries.map((entry, index) => ({ key: String(index), text: formatActualPayment(entry), method: entry.method }))}
      limit={limit}
      className={className}
    />
  );
}

/**
 * The This month table's compact "Actual payment" cell (about 120px): the row's entries (at most
 * three, the last one "+N more" when there are more), each its amount with the method muted beneath,
 * and an icon button that opens the full editor in a popover.
 * The popover only edits the row's drafts; nothing is saved until the row's Save / Mark paid.
 * "Unsaved" shows while the drafts differ from the saved entries.
 */
export function ActualPaymentsCell({
  value,
  saved,
  onChange,
  methods,
  accountCurrencies,
  currencies,
  open,
  onOpenChange,
  disabled = false,
  idPrefix,
  labelFor,
  showErrors = false,
  className,
}: {
  value: ActualPaymentDraft[];
  /** The entries as last saved, to tell whether the drafts have unsaved changes. */
  saved: SavedActualPayment[];
  onChange: (value: ActualPaymentDraft[]) => void;
  /** Active account (payment method) names, in display order. */
  methods: string[];
  /** Account name → currency code, passed to the editor (prefills an empty Currency). */
  accountCurrencies?: Record<string, string>;
  currencies: CurrencyChoice[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled?: boolean;
  idPrefix: string;
  labelFor?: string;
  showErrors?: boolean;
  className?: string;
}) {
  const suffix = labelFor ? ` for ${labelFor}` : "";
  const lines: SummaryLine[] = value
    .filter((draft) => !isBlank(draft))
    .map((draft) => {
      const amount = draft.amount.trim();
      const invalid = amountInvalid(amount);
      return {
        key: draft.key,
        text: `${draft.currency || "—"} ${amount ? (invalid ? amount : groupActualAmount(amount)) : "—"}`,
        method: draft.method || null,
        // Same marking as the editor: a bad amount at once, a half-filled entry once a save was refused.
        invalid: invalid || (showErrors && (needsMethod(draft) || !draft.currency || !amount)),
      };
    });
  const unsaved = draftsChanged(value, saved);

  return (
    <div data-slot="actual-payments-cell" className={cn("flex w-30 items-start gap-1", className)}>
      <div className="min-w-0 flex-1 py-0.5 text-xs">
        {lines.length ? (
          <SummaryLines lines={lines} limit={CELL_LINES} />
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
        {unsaved ? (
          <p data-slot="actual-payments-unsaved" className="mt-0.5 flex items-center gap-1 text-muted-foreground" title="Press Save to keep the changes">
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warning" />
            Unsaved
          </p>
        ) : null}
      </div>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger
          disabled={disabled}
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="shrink-0 text-muted-foreground hover:text-foreground"
              aria-label={`Edit actual payments${suffix}`}
              title="Edit actual payments"
              data-slot="actual-payments-edit"
            />
          }
        >
          {lines.length ? <Pencil /> : <Plus />}
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[28rem] max-w-[calc(100vw-1rem)]" data-slot="actual-payments-popover">
          <PopoverHeader>
            <PopoverTitle>Actual payment</PopoverTitle>
            <PopoverDescription className="text-xs">For reference only. Not counted in any totals.</PopoverDescription>
          </PopoverHeader>
          {/* Up to 20 entries: scroll inside the popover rather than run off the screen. */}
          <div className="-mx-1 max-h-72 overflow-y-auto px-1 py-0.5">
            <ActualPaymentsEditor
              idPrefix={idPrefix}
              labelFor={labelFor}
              value={value}
              onChange={onChange}
              methods={methods}
              accountCurrencies={accountCurrencies}
              currencies={currencies}
              disabled={disabled}
              showErrors={showErrors}
            />
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-border pt-2.5">
            <p className="text-xs text-muted-foreground">Save the row to keep changes.</p>
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
              Done
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
