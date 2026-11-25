"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Role } from "@prisma/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ROLE_LABELS } from "@/lib/permissions";
import { send } from "@/lib/client-api";

const ROLES: Role[] = ["ADMIN", "ACCOUNTS_MANAGER", "ACCOUNTS_STAFF", "VIEWER"];

export function InviteUser() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("ACCOUNTS_STAFF");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      await send("/api/users", "POST", { name, email, role, password });
      toast.success(`Invited ${email}. Share the password with them directly.`);
      setName("");
      setEmail("");
      setPassword("");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not invite");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-3 rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
      <h2 className="font-display text-2xl">Invite someone</h2>
      <p className="text-sm text-muted-foreground">There is no public sign-up. Set a starting password and send it to them.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="invite-name">Name</Label>
          <Input id="invite-name" value={name} onChange={(event) => setName(event.target.value)} required />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="invite-email">Email</Label>
          <Input id="invite-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </div>
        <div className="grid gap-1.5">
          <Label>Role</Label>
          <Select value={role} onValueChange={(value) => value && setRole(value as Role)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROLES.map((item) => (
                <SelectItem key={item} value={item}>
                  {ROLE_LABELS[item]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="invite-password">Starting password</Label>
          <Input
            id="invite-password"
            type="text"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            minLength={10}
          />
        </div>
      </div>
      <Button type="submit" className="h-10 w-fit" disabled={pending}>
        {pending ? "Inviting…" : "Create account"}
      </Button>
    </form>
  );
}

export function UserRowActions({
  user,
  isSelf,
}: {
  isSelf: boolean;
  user: { id: string; role: Role; active: boolean };
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function patch(body: Record<string, unknown>) {
    setPending(true);
    try {
      await send(`/api/users/${user.id}`, "PATCH", body);
      toast.success("Account updated");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <select
        aria-label="Role"
        disabled={pending || isSelf}
        value={user.role}
        onChange={(event) => patch({ role: event.target.value })}
        className="h-8 rounded-lg border border-input bg-white px-2 text-xs"
      >
        {ROLES.map((item) => (
          <option key={item} value={item}>
            {ROLE_LABELS[item]}
          </option>
        ))}
      </select>
      <Button
        size="sm"
        variant="outline"
        disabled={pending || isSelf}
        onClick={() => patch({ active: !user.active })}
      >
        {user.active ? "Deactivate" : "Reactivate"}
      </Button>
    </div>
  );
}
