"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Loader2, MoreHorizontal, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/form-field";
import { FormError } from "@/components/users/user-dialogs";
import { send } from "@/lib/client-api";
import type { PaymentMethodView } from "@/lib/services/payment-methods";
import type { CurrencyOption } from "@/lib/services/currencies";

export const NAME_MAX = 40;
export const IN_USE_HINT = "In use — turn it off instead";

type MethodRef = Pick<PaymentMethodView, "id" | "name" | "currency" | "active" | "usageCount">;

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function SubmitLabel({ pending, idle, busy }: { pending: boolean; idle: string; busy: string }) {
  return (
    <>
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
      {pending ? busy : idle}
    </>
  );
}

// ---------------------------------------------------------------------------
// Add / edit (name and currency)
// ---------------------------------------------------------------------------

function MethodNameDialog({
  method,
  currencies,
  open,
  onOpenChange,
  finalFocus,
}: {
  /** Omit to add a new account. */
  method?: MethodRef;
  /** Active currencies, for the Currency dropdown. */
  currencies: CurrencyOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  finalFocus?: React.RefObject<HTMLElement | null>;
}) {
  const router = useRouter();
  const uid = useId();
  const [name, setName] = useState(method?.name ?? "");
  const [currency, setCurrency] = useState(method?.currency ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = name.trim();
  const unchanged = method ? trimmed === method.name && currency === (method.currency ?? "") : false;
  // A saved currency that has been turned off since stays selectable, marked "(off)".
  const savedOff = method?.currency && !currencies.some((option) => option.code === method.currency) ? method.currency : null;

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!trimmed) return setError("Enter a name");
    if (!currency) return setError("Choose a currency");
    if (unchanged) return onOpenChange(false);
    setPending(true);
    setError(null);
    try {
      if (method) {
        const changes: { name?: string; currency?: string } = {};
        if (trimmed !== method.name) changes.name = trimmed;
        if (currency !== (method.currency ?? "")) changes.currency = currency;
        const saved = await send<PaymentMethodView>(`/api/payment-methods/${method.id}`, "PATCH", changes);
        toast.success(`Saved ${saved.name}`);
      } else {
        const saved = await send<PaymentMethodView>("/api/payment-methods", "POST", { name: trimmed, currency });
        toast.success(`Added ${saved.name}`);
      }
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err, method ? "Could not save the account" : "Could not add the account"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent finalFocus={finalFocus}>
        <form onSubmit={onSubmit} className="grid gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>{method ? "Edit account" : "Add account"}</DialogTitle>
            <DialogDescription>
              {method ? "The name is shown in the Account dropdown." : "It's added to the end of the Account dropdown."}
            </DialogDescription>
          </DialogHeader>
          <FormField label="Name" htmlFor={`${uid}-name`} hint={`Up to ${NAME_MAX} characters.`}>
            <Input
              id={`${uid}-name`}
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={NAME_MAX}
              placeholder="e.g. MIG USA"
              autoComplete="off"
              required
              autoFocus
            />
          </FormField>
          <FormField label="Currency" htmlFor={`${uid}-currency`}>
            <NativeSelect
              id={`${uid}-currency`}
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
              required
              className="w-full"
              selectClassName="w-full"
            >
              <option value="">Choose a currency</option>
              {currencies.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.code} · {option.name}
                </option>
              ))}
              {savedOff ? <option value={savedOff}>{savedOff} (off)</option> : null}
            </NativeSelect>
          </FormField>
          <FormError message={error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !trimmed || !currency || unchanged} aria-busy={pending}>
              <SubmitLabel
                pending={pending}
                idle={method ? "Save" : "Add account"}
                busy={method ? "Saving…" : "Adding…"}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AddPaymentMethodButton({ currencies }: { currencies: CurrencyOption[] }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={triggerRef}
        onClick={() => {
          setKey((value) => value + 1);
          setOpen(true);
        }}
      >
        <Plus aria-hidden />
        Add account
      </Button>
      <MethodNameDialog key={key} currencies={currencies} open={open} onOpenChange={setOpen} finalFocus={triggerRef} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

function DeleteMethodDialog({
  method,
  open,
  onOpenChange,
}: {
  method: MethodRef;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setPending(true);
    setError(null);
    try {
      await send(`/api/payment-methods/${method.id}`, "DELETE");
      toast.success(`Deleted ${method.name}`);
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err, "Could not delete the account"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {method.name}?</DialogTitle>
          <DialogDescription>
            No payment uses this account, so nothing else changes. It disappears from the Account dropdown and can&apos;t be
            restored.
          </DialogDescription>
        </DialogHeader>
        <FormError message={error} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={confirm} disabled={pending} aria-busy={pending}>
            <SubmitLabel pending={pending} idle="Delete account" busy="Deleting…" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Row menu: edit, turn off / on, delete
// ---------------------------------------------------------------------------

type RowDialog = { kind: "edit" | "delete"; open: boolean; key: number };

export function PaymentMethodRowActions({ method, currencies }: { method: MethodRef; currencies: CurrencyOption[] }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<RowDialog | null>(null);
  const [toggling, setToggling] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const busy = toggling || refreshing;
  const inUse = method.usageCount > 0;

  const openDialog = (kind: RowDialog["kind"]) =>
    setDialog((current) => ({ kind, open: true, key: (current?.key ?? 0) + 1 }));
  const onOpenChange = (open: boolean) => setDialog((current) => (current ? { ...current, open } : current));

  async function toggleActive() {
    setToggling(true);
    try {
      await send(`/api/payment-methods/${method.id}`, "PATCH", { active: !method.active });
      toast.success(method.active ? `Turned off ${method.name}` : `Turned on ${method.name}`);
      startTransition(() => router.refresh());
    } catch (err) {
      toast.error(errorMessage(err, method.active ? "Could not turn the account off" : "Could not turn the account on"));
    } finally {
      setToggling(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${method.name}`} disabled={busy} aria-busy={busy} />
          }
          className="text-muted-foreground data-popup-open:bg-muted data-popup-open:text-foreground"
        >
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : <MoreHorizontal />}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-44">
          <DropdownMenuItem onClick={() => openDialog("edit")}>Edit</DropdownMenuItem>
          <DropdownMenuItem onClick={toggleActive}>{method.active ? "Turn off" : "Turn on"}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            disabled={inUse}
            onClick={() => openDialog("delete")}
            className={inUse ? "flex-col items-start gap-0 py-1.5" : undefined}
          >
            Delete
            {inUse ? <span className="text-xs text-muted-foreground">{IN_USE_HINT}</span> : null}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog?.kind === "edit" ? (
        <MethodNameDialog key={dialog.key} method={method} currencies={currencies} open={dialog.open} onOpenChange={onOpenChange} />
      ) : null}
      {dialog?.kind === "delete" ? (
        <DeleteMethodDialog key={dialog.key} method={method} open={dialog.open} onOpenChange={onOpenChange} />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Reorder
// ---------------------------------------------------------------------------

export function MoveButtons({ method, isFirst, isLast }: { method: Pick<MethodRef, "id" | "name">; isFirst: boolean; isLast: boolean }) {
  const router = useRouter();
  const [moving, setMoving] = useState<"up" | "down" | null>(null);
  const [refreshing, startTransition] = useTransition();
  const busy = moving !== null || refreshing;

  async function move(direction: "up" | "down") {
    setMoving(direction);
    try {
      await send(`/api/payment-methods/${method.id}/move`, "POST", { direction });
      // Keep the buttons disabled until the new order has rendered.
      startTransition(() => router.refresh());
    } catch (err) {
      toast.error(errorMessage(err, "Could not change the order"));
    } finally {
      setMoving(null);
    }
  }

  return (
    <div className="flex items-center gap-0.5">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Move ${method.name} up`}
        title="Move up"
        disabled={isFirst || busy}
        aria-busy={moving === "up"}
        onClick={() => move("up")}
      >
        {moving === "up" ? <Loader2 className="animate-spin" aria-hidden /> : <ArrowUp aria-hidden />}
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Move ${method.name} down`}
        title="Move down"
        disabled={isLast || busy}
        aria-busy={moving === "down"}
        onClick={() => move("down")}
      >
        {moving === "down" ? <Loader2 className="animate-spin" aria-hidden /> : <ArrowDown aria-hidden />}
      </Button>
    </div>
  );
}
