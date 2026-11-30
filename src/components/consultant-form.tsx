"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Currency } from "@prisma/client";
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
}: {
  mode: "create" | "edit";
  currencyLocked?: boolean;
  consultant?: {
    id: string;
    name: string;
    phone: string;
    email: string;
    currency: Currency;
    notes: string | null;
  };
}) {
  const router = useRouter();
  const [name, setName] = useState(consultant?.name ?? "");
  const [phone, setPhone] = useState(consultant?.phone ?? "");
  const [email, setEmail] = useState(consultant?.email ?? "");
  const [currency, setCurrency] = useState<Currency>(consultant?.currency ?? "CAD");
  const [notes, setNotes] = useState(consultant?.notes ?? "");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      const body = { name, phone, email, currency, notes };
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
    <form onSubmit={onSubmit} className="max-w-2xl rounded-lg border border-border bg-card shadow-xs">
      <section className="grid gap-4 p-5">
        <div>
          <h2 className="text-[15px] leading-snug font-semibold text-foreground">Contact details</h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Who we contact about payments.</p>
        </div>
        <FormField label="Name" htmlFor="name">
          <Input id="name" value={name} onChange={(event) => setName(event.target.value)} required />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Phone" htmlFor="phone">
            <Input id="phone" type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required />
          </FormField>
          <FormField label="Email" htmlFor="email">
            <Input id="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </FormField>
        </div>
      </section>
      <section className="grid gap-4 border-t border-border p-5">
        <div>
          <h2 className="text-[15px] leading-snug font-semibold text-foreground">Repayment</h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Currency and anything the team should know.</p>
        </div>
        <FormField
          label="Payment currency"
          htmlFor="currency"
          hint={
            currencyLocked
              ? "Currency is locked because this consultant already has a payment plan."
              : "Every instalment on this profile uses this currency. USD and CAD are never added together."
          }
        >
          <Select
            value={currency}
            onValueChange={(value) => {
              if (value === "USD" || value === "CAD") setCurrency(value);
            }}
            disabled={currencyLocked}
          >
            <SelectTrigger id="currency" className="w-full sm:w-72">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="USD">USD — US dollar</SelectItem>
              <SelectItem value="CAD">CAD — Canadian dollar</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Notes" htmlFor="notes" optional>
          <Textarea id="notes" value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} />
        </FormField>
      </section>
      <div className="flex flex-col-reverse gap-2 border-t border-border bg-muted/50 px-5 py-3 sm:flex-row sm:justify-end">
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
