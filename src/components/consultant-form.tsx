"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/form-field";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { send } from "@/lib/client-api";

export function ConsultantForm({
  mode,
  consultant,
  currencyLocked,
  currencies,
}: {
  mode: "create" | "edit";
  currencyLocked?: boolean;
  consultant?: {
    id: string;
    name: string;
    currency: string;
    notes: string | null;
  };
  /** Active configured currencies, in display order. */
  currencies: { code: string; name: string }[];
}) {
  const router = useRouter();
  const [name, setName] = useState(consultant?.name ?? "");
  const [currency, setCurrency] = useState<string>(
    consultant?.currency ?? (currencies.some((option) => option.code === "CAD") ? "CAD" : (currencies[0]?.code ?? "")),
  );
  // A saved currency that has been turned off since stays selectable, marked "(off)".
  const savedOff =
    consultant && !currencies.some((option) => option.code === consultant.currency) ? consultant.currency : null;
  const [notes, setNotes] = useState(consultant?.notes ?? "");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      const body = { name, currency, notes };
      if (mode === "create") {
        const created = await send<{ id: string }>("/api/consultants", "POST", body);
        toast.success("Consultant profile created");
        router.push(`/consultants/${created.id}`);
      } else if (consultant) {
        await send(`/api/consultants/${consultant.id}`, "PATCH", body);
        toast.success("Profile updated");
        router.push(`/consultants/${consultant.id}`);
      }
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save");
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid max-w-2xl gap-6">
      <section className="grid gap-4">
        <div>
          <h2 className="text-sm leading-6 font-semibold text-foreground">Profile</h2>
          <p className="text-[13px] leading-5 text-muted-foreground">Name, payment currency and anything the team should know.</p>
        </div>
        <FormField label="Name" htmlFor="name">
          <Input id="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required />
        </FormField>
        <FormField
          label="Payment currency"
          htmlFor="currency"
          hint={
            currencyLocked
              ? "Currency is locked because this consultant already has a payment plan."
              : "Every instalment on this profile uses this currency. Different currencies are never added together."
          }
        >
          <Select
            value={currency}
            onValueChange={(value) => {
              if (typeof value === "string") setCurrency(value);
            }}
            disabled={currencyLocked}
          >
            <SelectTrigger id="currency" className="w-full sm:w-72">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {currencies.map((option) => (
                <SelectItem key={option.code} value={option.code}>
                  {option.code} — {option.name}
                </SelectItem>
              ))}
              {savedOff ? <SelectItem value={savedOff}>{savedOff} (off)</SelectItem> : null}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Notes" htmlFor="notes" optional>
          <Textarea id="notes" value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} maxLength={1000} />
        </FormField>
      </section>
      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : mode === "create" ? "Create profile" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
