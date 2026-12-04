"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import {
  MAX_ACTUAL_PAYMENTS,
  actualAmountProblem,
  formatActualPayment,
  groupActualAmount,
  normalizeActualAmount,
  type CurrencyChoice,
  type SavedActualPayment,
} from "@/lib/actual-payments-client";

/*
 * "Actual payment" entries: any number of { currency, paid amount } rows recorded against an
 * instalment for reference (INR 50,000.00 + CAD 300.00 against a USD 1,000.00 instalment).
 * They are never summed, converted or used in a total or status; each entry stands alone.
 */

/** One editable entry. `key` is stable for React; `id` is the saved entry's id (absent for new rows). */
export type ActualPaymentDraft = {
  key: string;
  id?: string;
  currency: string;
  amount: string;
  /** The saved entry's currency, kept selectable (as "XYZ (off)") if it has been turned off since. */
  savedCurrency?: string;
};

let nextKey = 0;
function newKey() {
  nextKey += 1;
  return `new-${nextKey}`;
}

function blankDraft(): ActualPaymentDraft {
  return { key: newKey(), currency: "", amount: "" };
}

function isBlank(draft: ActualPaymentDraft) {
  return !draft.currency && !draft.amount.trim();
}

/** Editable rows from the saved entries (amounts shown grouped: "50,000.00"). */
export function toDrafts(saved: SavedActualPayment[]): ActualPaymentDraft[] {
  return saved.map((entry) => ({
    key: entry.id,
    id: entry.id,
    currency: entry.currency,
    amount: groupActualAmount(entry.amount),
    savedCurrency: entry.currency,
  }));
}

/** The PUT body's entries, in order. Fully blank rows are dropped; amounts are sent ungrouped ("50000.00"). */
export function draftsPayload(drafts: ActualPaymentDraft[]): { id?: string; currency: string; amount: string }[] {
  return drafts
    .filter((draft) => !isBlank(draft))
    .map((draft) => ({
      ...(draft.id ? { id: draft.id } : {}),
      currency: draft.currency,
      amount: normalizeActualAmount(draft.amount) ?? draft.amount.trim(),
    }));
}

/** True when saving would change the entries (currency or amount, in order). Fully blank rows don't count. */
export function draftsChanged(drafts: ActualPaymentDraft[], saved: SavedActualPayment[]): boolean {
  const next = draftsPayload(drafts);
  if (next.length !== saved.length) return true;
  return next.some((entry, index) => {
    const before = saved[index];
    return entry.currency !== before.currency || entry.amount !== (normalizeActualAmount(before.amount) ?? before.amount);
  });
}

/** What's wrong with the entries before anything is sent, or null when they can be saved. */
export function draftsError(drafts: ActualPaymentDraft[]): string | null {
  const filled = drafts.filter((draft) => !isBlank(draft));
  if (filled.length > MAX_ACTUAL_PAYMENTS) return `Add up to ${MAX_ACTUAL_PAYMENTS} actual payments.`;
  for (const draft of filled) {
    if (!draft.currency) return "Choose a currency for each actual payment.";
    if (!draft.amount.trim()) return `Enter the paid amount for the ${draft.currency} actual payment.`;
    const problem = actualAmountProblem(draft.amount);
    if (problem) return `The ${draft.currency} actual payment amount ${problem}.`;
  }
  return null;
}

/** An amount the user has typed that can't be saved as is (blank is fine). */
function amountInvalid(value: string) {
  return !!value.trim() && actualAmountProblem(value) !== null;
}

/**
 * Controlled editor for an instalment's actual payment entries.
 * Each row: [Currency select] [Paid amount] [remove ×]; "+ Add" below adds a row.
 *   compact (This month table): 28px controls, narrow fixed widths, icon-only "+", "—" when empty.
 *   default (dialog, stacked lists): 32px controls filling the width, a blank row ready when empty.
 */
export function ActualPaymentsEditor({
  value,
  onChange,
  currencies,
  disabled = false,
  compact = false,
  idPrefix,
  labelFor,
  showErrors = false,
  className,
}: {
  value: ActualPaymentDraft[];
  onChange: (value: ActualPaymentDraft[]) => void;
  currencies: CurrencyChoice[];
  disabled?: boolean;
  compact?: boolean;
  /** Unique per editor on the page; control ids are `${idPrefix}-currency-${n}` / `${idPrefix}-amount-${n}` (n from 1). */
  idPrefix: string;
  /** Appended to the accessible names, e.g. a consultant's name in a table of many rows. */
  labelFor?: string;
  /** Also mark half-filled rows (currency without amount, or the reverse): set once a save was refused. */
  showErrors?: boolean;
  className?: string;
}) {
  // Without entries the full editor shows one blank row to type into; it becomes real once edited.
  // (Its key is reused if every row is removed again; it is never shown next to real rows.)
  const [placeholder] = useState(blankDraft);
  const showingPlaceholder = !compact && !value.length;
  const rows = showingPlaceholder ? [placeholder] : value;

  // Focus follows the user's action: a new row's currency after "+", the add button after removing.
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
  const active = new Set(currencies.map((currency) => currency.code));

  function update(index: number, patch: Partial<ActualPaymentDraft>) {
    if (showingPlaceholder) {
      onChange([{ ...placeholder, ...patch }]);
      return;
    }
    onChange(value.map((draft, item) => (item === index ? { ...draft, ...patch } : draft)));
  }

  function add() {
    const draft = blankDraft();
    const next = showingPlaceholder ? [placeholder, draft] : [...value, draft];
    focusTarget.current = `${idPrefix}-currency-${next.length}`;
    onChange(next);
  }

  function remove(index: number) {
    if (showingPlaceholder) return;
    focusTarget.current = "add";
    onChange(value.filter((_, item) => item !== index));
  }

  const controlSize = compact ? "sm" : "default";

  return (
    <div data-slot="actual-payments-editor" className={cn("grid", compact ? "w-max gap-1" : "gap-2", className)}>
      {rows.map((draft, index) => {
        const n = index + 1;
        // Turned-off currencies stay selectable for the entry that already uses them.
        const extra = [draft.savedCurrency, draft.currency].filter(
          (code, item, list): code is string => !!code && !active.has(code) && list.indexOf(code) === item,
        );
        return (
          <div
            key={draft.key}
            data-slot="actual-payment-row"
            className={cn(
              "grid items-center",
              compact
                ? "grid-cols-[4rem_6rem_1.25rem] gap-1"
                : "grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_1.75rem] gap-2 max-sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_2.25rem]",
            )}
          >
            <NativeSelect
              id={`${idPrefix}-currency-${n}`}
              size={controlSize}
              aria-label={`Actual payment ${n} currency${suffix}`}
              value={draft.currency}
              // The narrow select clips "XYZ (off)" to "XYZ": the tooltip keeps the "(off)".
              title={compact && draft.currency ? `${draft.currency}${active.has(draft.currency) ? "" : " (off)"}` : undefined}
              disabled={disabled}
              aria-invalid={showErrors && !draft.currency && draft.amount.trim() ? true : undefined}
              onChange={(event) => update(index, { currency: event.target.value })}
              className="w-full"
              selectClassName={cn("w-full", compact && "pr-6 pl-2")}
            >
              <option value="">{compact ? "Code" : "Currency"}</option>
              {currencies.map((currency) => (
                <option key={currency.code} value={currency.code} title={currency.name}>
                  {currency.code}
                </option>
              ))}
              {extra.map((code) => (
                <option key={code} value={code}>
                  {code} (off)
                </option>
              ))}
            </NativeSelect>
            <Input
              id={`${idPrefix}-amount-${n}`}
              inputMode="decimal"
              autoComplete="off"
              aria-label={`Actual payment ${n} paid amount${suffix}`}
              placeholder={compact ? "Amount" : "Paid amount"}
              // A long amount (INR 12,34,56,789.00) can still overflow the narrow cell: show it in full on hover.
              title={compact && draft.amount ? draft.amount : undefined}
              value={draft.amount}
              disabled={disabled}
              aria-invalid={
                amountInvalid(draft.amount) || (showErrors && draft.currency && !draft.amount.trim()) ? true : undefined
              }
              onChange={(event) => update(index, { amount: event.target.value })}
              onBlur={() => {
                // Tidy a valid amount on the way out ("50000" → "50,000.00"); leave anything else for the error.
                const tidy = draft.amount.trim() && !amountInvalid(draft.amount) ? groupActualAmount(draft.amount) : draft.amount;
                if (tidy !== draft.amount) update(index, { amount: tidy });
              }}
              className={cn("text-right tabular", compact && "h-7 px-1 text-[13px]")}
            />
            {showingPlaceholder ? (
              <span aria-hidden />
            ) : (
              <Button
                type="button"
                variant="ghost"
                size={compact ? "icon-xs" : "icon-sm"}
                // Phones: a 36px target, level with the controls.
                className={compact ? "size-5" : "max-sm:size-9"}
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
      {compact ? (
        <div className="flex h-6 items-center gap-1.5">
          <Button
            ref={addRef}
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={disabled || full}
            onClick={add}
            aria-label={`Add actual payment${suffix}`}
            aria-describedby={full ? `${idPrefix}-full` : undefined}
            title={full ? `Up to ${MAX_ACTUAL_PAYMENTS} actual payments` : "Add actual payment"}
            data-slot="actual-payment-add"
          >
            <Plus />
          </Button>
          {value.length ? null : <span className="text-muted-foreground">—</span>}
          {full ? (
            <span id={`${idPrefix}-full`} className="text-xs text-muted-foreground">
              Up to {MAX_ACTUAL_PAYMENTS}
            </span>
          ) : null}
        </div>
      ) : (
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
      )}
    </div>
  );
}

/** Saved entries, read only: one per line ("INR 50,000.00"), or "—" when there are none. Never totalled. */
export function ActualPaymentsList({
  entries,
  className,
}: {
  entries: { currency: string; amount: string }[];
  className?: string;
}) {
  if (!entries.length) {
    return <span className={cn("text-muted-foreground", className)}>—</span>;
  }
  return (
    <ul data-slot="actual-payments-list" className={cn("grid gap-0.5", className)}>
      {entries.map((entry, index) => (
        <li key={index} className="tabular whitespace-nowrap">
          {formatActualPayment(entry)}
        </li>
      ))}
    </ul>
  );
}
