"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, MoreHorizontal, Plus } from "lucide-react";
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/form-field";
import { FormError } from "@/components/users/user-dialogs";
import { send } from "@/lib/client-api";
import type { CurrencyView } from "@/lib/services/currencies";

export const CODE_LENGTH = 3;
export const NAME_MAX = 40;

type CurrencyRef = Pick<CurrencyView, "id" | "code" | "name" | "active">;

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
// Add / rename
// ---------------------------------------------------------------------------

function CurrencyDialog({
  currency,
  open,
  onOpenChange,
  finalFocus,
}: {
  /** Omit to add a new currency. */
  currency?: CurrencyRef;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  finalFocus?: React.RefObject<HTMLElement | null>;
}) {
  const router = useRouter();
  const uid = useId();
  const [code, setCode] = useState(currency?.code ?? "");
  const [name, setName] = useState(currency?.name ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmedName = name.trim();
  const codeValid = currency ? true : /^[A-Z]{3}$/.test(code);
  const unchanged = currency ? trimmedName === currency.name : false;

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!codeValid) return setError("Enter a 3-letter code");
    if (!trimmedName) return setError("Enter a name");
    if (unchanged) return onOpenChange(false);
    setPending(true);
    setError(null);
    try {
      if (currency) {
        const saved = await send<CurrencyView>(`/api/currencies/${currency.id}`, "PATCH", { name: trimmedName });
        toast.success(`Renamed ${saved.code} to ${saved.name}`);
      } else {
        const saved = await send<CurrencyView>("/api/currencies", "POST", { code, name: trimmedName });
        toast.success(`Added ${saved.code} · ${saved.name}`);
      }
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err, currency ? "Could not rename the currency" : "Could not add the currency"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent finalFocus={finalFocus}>
        <form onSubmit={onSubmit} className="grid gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>{currency ? `Rename ${currency.code}` : "Add currency"}</DialogTitle>
            <DialogDescription>
              {currency
                ? "The code can't be changed. Only the name shown next to it."
                : "It becomes available when recording an actual payment."}
            </DialogDescription>
          </DialogHeader>
          <FormField
            label="Code"
            htmlFor={`${uid}-code`}
            hint={currency ? "Set when the currency was added." : "3 letters, e.g. INR."}
          >
            <Input
              id={`${uid}-code`}
              value={code}
              onChange={(event) =>
                setCode(
                  event.target.value
                    .toUpperCase()
                    .replace(/[^A-Z]/g, "")
                    .slice(0, CODE_LENGTH),
                )
              }
              // No maxLength: it would cut pasted text (" inr", "u.s.d") before the cleanup above.
              placeholder="INR"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              readOnly={Boolean(currency)}
              aria-readonly={currency ? true : undefined}
              className={currency ? "w-24 bg-muted font-medium text-muted-foreground" : "w-24 font-medium"}
              required={!currency}
              autoFocus={!currency}
            />
          </FormField>
          <FormField label="Name" htmlFor={`${uid}-name`} hint={`Up to ${NAME_MAX} characters.`}>
            <Input
              id={`${uid}-name`}
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={NAME_MAX}
              placeholder="e.g. Indian rupee"
              autoComplete="off"
              required
              autoFocus={Boolean(currency)}
            />
          </FormField>
          <FormError message={error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !codeValid || !trimmedName || unchanged} aria-busy={pending}>
              <SubmitLabel
                pending={pending}
                idle={currency ? "Save name" : "Add currency"}
                busy={currency ? "Saving…" : "Adding…"}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AddCurrencyButton() {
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
        Add currency
      </Button>
      <CurrencyDialog key={key} open={open} onOpenChange={setOpen} finalFocus={triggerRef} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Row menu: rename, turn off / on
// ---------------------------------------------------------------------------

export function CurrencyRowActions({ currency }: { currency: CurrencyRef }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<{ open: boolean; key: number } | null>(null);
  const [toggling, setToggling] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const busy = toggling || refreshing;

  const openRename = () => setDialog((current) => ({ open: true, key: (current?.key ?? 0) + 1 }));
  const onOpenChange = (open: boolean) => setDialog((current) => (current ? { ...current, open } : current));

  async function toggleActive() {
    setToggling(true);
    try {
      await send<CurrencyView>(`/api/currencies/${currency.id}`, "PATCH", { active: !currency.active });
      toast.success(currency.active ? `Turned off ${currency.code}` : `Turned on ${currency.code}`);
      startTransition(() => router.refresh());
    } catch (err) {
      toast.error(errorMessage(err, currency.active ? "Could not turn the currency off" : "Could not turn the currency on"));
    } finally {
      setToggling(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Actions for ${currency.code}`}
              disabled={busy}
              aria-busy={busy}
            />
          }
          className="text-muted-foreground data-popup-open:bg-muted data-popup-open:text-foreground"
        >
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : <MoreHorizontal />}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-44">
          <DropdownMenuItem onClick={openRename}>Rename</DropdownMenuItem>
          <DropdownMenuItem onClick={toggleActive}>{currency.active ? "Turn off" : "Turn on"}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog ? (
        <CurrencyDialog key={dialog.key} currency={currency} open={dialog.open} onOpenChange={onOpenChange} />
      ) : null}
    </>
  );
}
