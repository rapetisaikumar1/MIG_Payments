"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Currency } from "@prisma/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
    <form onSubmit={onSubmit} className="grid max-w-xl gap-4 rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
      <div className="grid gap-1.5">
        <Label htmlFor="name">Name</Label>
        <Input id="name" value={name} onChange={(event) => setName(event.target.value)} required />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="phone">Phone</Label>
          <Input id="phone" value={phone} onChange={(event) => setPhone(event.target.value)} required />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label>Payment currency</Label>
        <Select
          value={currency}
          onValueChange={(value) => {
            if (value === "USD" || value === "CAD") setCurrency(value);
          }}
          disabled={currencyLocked}
        >
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="USD">USD — US dollar</SelectItem>
            <SelectItem value="CAD">CAD — Canadian dollar</SelectItem>
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          {currencyLocked
            ? "Currency is locked because this consultant already has a payment plan."
            : "Every instalment on this profile uses this currency. USD and CAD are never added together."}
        </p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="notes">Notes</Label>
        <Textarea id="notes" value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} />
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={pending} className="h-10">
          {pending ? "Saving…" : mode === "create" ? "Create profile" : "Save changes"}
        </Button>
        <Button type="button" variant="outline" className="h-10" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
