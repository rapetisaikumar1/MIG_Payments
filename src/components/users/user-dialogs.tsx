"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CircleAlert, KeyRound, Loader2, LogOut, ShieldAlert, Sparkles, UserPlus } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/form-field";
import { PasswordInput, PasswordRuleList, SecretReveal } from "@/components/users/password-input";
import { generatePassword, isValidPassword } from "@/components/users/password";
import { send } from "@/lib/client-api";
import type { UserView } from "@/lib/services/users";
import type { AssignableRole } from "@/lib/services/roles";
import { cn } from "cn";

export type DialogUser = Pick<UserView, "id" | "name" | "email" | "active" | "role" | "isSelf" | "canManage">;

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

/** Inline error block used inside dialogs (DESIGN.md "Inline error block"). */
export function FormError({ message, id }: { message: string | null; id?: string }) {
  if (!message) return null;
  return (
    <p
      id={id}
      role="alert"
      className="flex items-start gap-2 rounded-md border border-danger/20 bg-danger-soft px-3 py-2.5 text-[13px] text-danger"
    >
      <CircleAlert className="mt-px size-4 shrink-0" aria-hidden />
      <span>{message}</span>
    </p>
  );
}

function RoleSelect({
  id,
  roles,
  value,
  onChange,
  disabled,
  placeholder,
}: {
  id: string;
  roles: readonly Pick<AssignableRole, "id" | "name">[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  return (
    <NativeSelect
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      disabled={disabled}
      className="w-full"
      selectClassName="w-full"
      required
    >
      {placeholder ? (
        <option value="" disabled>
          {placeholder}
        </option>
      ) : null}
      {roles.map((role) => (
        <option key={role.id} value={role.id}>
          {role.name}
        </option>
      ))}
    </NativeSelect>
  );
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
// Add user
// ---------------------------------------------------------------------------

export function AddUserDialog({
  open,
  onOpenChange,
  assignableRoles,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assignableRoles: readonly AssignableRole[];
}) {
  const router = useRouter();
  const uid = useId();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState("");
  const [password, setPassword] = useState("");
  const [generated, setGenerated] = useState(false);
  const [mustChange, setMustChange] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ user: UserView; password: string | null } | null>(null);

  const role = assignableRoles.find((item) => item.id === roleId);
  const passwordOk = isValidPassword(password);

  function reset() {
    setName("");
    setEmail("");
    setRoleId("");
    setPassword("");
    setGenerated(false);
    setMustChange(true);
    setError(null);
    setCreated(null);
  }

  function changeOpen(next: boolean) {
    if (pending) return;
    onOpenChange(next);
    if (!next) {
      if (created) router.refresh();
      // Let the close animation finish before clearing the form.
      setTimeout(reset, 200);
    }
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!roleId) return setError("Choose a role");
    if (!passwordOk) return setError("The password must be at least 10 characters and include a letter and a number");
    setPending(true);
    setError(null);
    try {
      const user = await send<UserView>("/api/users", "POST", {
        name,
        email,
        roleId,
        password,
        mustChangePassword: mustChange,
      });
      toast.success(`${user.name} can now sign in as ${user.role.name}`);
      if (generated) {
        setCreated({ user, password });
      } else {
        onOpenChange(false);
        router.refresh();
        setTimeout(reset, 200);
      }
    } catch (err) {
      setError(errorMessage(err, "Could not create the user"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="sm:max-w-lg">
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>User created</DialogTitle>
              <DialogDescription>
                {created.user.name} ({created.user.email}) was added as {created.user.role.name}.
              </DialogDescription>
            </DialogHeader>
            <SecretReveal label="Password" value={created.password ?? ""} />
            <Alert variant="warning">
              <ShieldAlert />
              <AlertTitle>Copy this password now</AlertTitle>
              <AlertDescription>
                It won&apos;t be shown again. Share it with {created.user.name.split(" ")[0]} privately
                {created.user.mustChangePassword ? "; they'll choose their own password at first sign-in." : "."}
              </AlertDescription>
            </Alert>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  changeOpen(false);
                  router.push(`/users/${created.user.id}`);
                }}
              >
                View user
              </Button>
              <Button onClick={() => changeOpen(false)}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={onSubmit} className="grid gap-4" noValidate>
            <DialogHeader>
              <DialogTitle>Add user</DialogTitle>
              <DialogDescription>They sign in with this email and the password you set here.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Full name" htmlFor={`${uid}-name`}>
                <Input
                  id={`${uid}-name`}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  autoComplete="off"
                  required
                  autoFocus
                />
              </FormField>
              <FormField label="Email" htmlFor={`${uid}-email`}>
                <Input
                  id={`${uid}-email`}
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="off"
                  placeholder="name@company.com"
                  required
                />
              </FormField>
            </div>
            <FormField
              label="Role"
              htmlFor={`${uid}-role`}
              hint={role ? role.description || `${role.permissions.length} permissions` : "Only roles you're allowed to assign are listed."}
            >
              <RoleSelect
                id={`${uid}-role`}
                roles={assignableRoles}
                value={roleId}
                onChange={setRoleId}
                placeholder="Choose a role"
              />
            </FormField>
            <div className="grid gap-1.5">
              <Label htmlFor={`${uid}-password`}>Password</Label>
              <PasswordInput
                id={`${uid}-password`}
                value={password}
                onChange={(value) => {
                  setPassword(value);
                  setGenerated(false);
                }}
                onGenerate={() => {
                  setPassword(generatePassword(16));
                  setGenerated(true);
                }}
                copyable
                autoComplete="new-password"
                aria-describedby={`${uid}-rules`}
                required
              />
              <PasswordRuleList value={password} id={`${uid}-rules`} />
            </div>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border bg-muted/40 px-3 py-2.5">
              <Checkbox checked={mustChange} onCheckedChange={(value) => setMustChange(Boolean(value))} className="mt-0.5" />
              <span className="grid gap-0.5">
                <span className="text-[13px] font-medium text-foreground">Require password change at next sign-in</span>
                <span className="text-xs text-muted-foreground">Recommended, so only they know their password.</span>
              </span>
            </label>
            <FormError message={error} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => changeOpen(false)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending || !name.trim() || !email.trim()} aria-busy={pending}>
                {pending ? null : <UserPlus aria-hidden />}
                <SubmitLabel pending={pending} idle="Add user" busy="Adding…" />
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Edit user
// ---------------------------------------------------------------------------

export function EditUserDialog({
  user,
  open,
  onOpenChange,
  assignableRoles,
}: {
  user: DialogUser;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assignableRoles: readonly AssignableRole[];
}) {
  const router = useRouter();
  const uid = useId();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [roleId, setRoleId] = useState(user.role.id);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const roleAssignable = assignableRoles.some((role) => role.id === user.role.id);
  const roleLocked = user.isSelf || !roleAssignable;
  // Keep the current role visible even when the actor could not assign it.
  const roleOptions = roleAssignable ? assignableRoles : [{ id: user.role.id, name: user.role.name }, ...assignableRoles];
  const roleHint = user.isSelf
    ? "You can't change your own role. Ask another administrator."
    : !roleAssignable
      ? "You can't assign roles with permissions you don't have."
      : roleId !== user.role.id
        ? `Changing the role signs ${user.name.split(" ")[0]} out on every device.`
        : assignableRoles.find((role) => role.id === roleId)?.description;

  const changes: Record<string, string> = {};
  if (name.trim() !== user.name) changes.name = name.trim();
  if (email.trim().toLowerCase() !== user.email) changes.email = email.trim();
  if (!roleLocked && roleId !== user.role.id) changes.roleId = roleId;
  const dirty = Object.keys(changes).length > 0;

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!dirty) return onOpenChange(false);
    setPending(true);
    setError(null);
    try {
      await send(`/api/users/${user.id}`, "PATCH", changes);
      toast.success("Changes saved");
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err, "Could not save the changes"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent>
        <form onSubmit={onSubmit} className="grid gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>Edit {user.isSelf ? "your account" : user.name}</DialogTitle>
            <DialogDescription>Update the name, sign-in email{roleLocked ? "" : " or role"}.</DialogDescription>
          </DialogHeader>
          <FormField label="Full name" htmlFor={`${uid}-name`}>
            <Input id={`${uid}-name`} value={name} onChange={(event) => setName(event.target.value)} required />
          </FormField>
          <FormField label="Email" htmlFor={`${uid}-email`} hint="Used to sign in.">
            <Input id={`${uid}-email`} type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </FormField>
          <FormField label="Role" htmlFor={`${uid}-role`} hint={roleHint}>
            <RoleSelect id={`${uid}-role`} roles={roleOptions} value={roleId} onChange={setRoleId} disabled={roleLocked} />
          </FormField>
          <FormError message={error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !dirty} aria-busy={pending}>
              <SubmitLabel pending={pending} idle="Save changes" busy="Saving…" />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Reset password
// ---------------------------------------------------------------------------

type ResetMode = "generate" | "set";

export function ResetPasswordDialog({
  user,
  open,
  onOpenChange,
}: {
  user: DialogUser;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const uid = useId();
  const [mode, setMode] = useState<ResetMode>("generate");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [temporary, setTemporary] = useState<string | null>(null);
  const firstName = user.name.split(" ")[0];

  function close() {
    if (pending) return;
    onOpenChange(false);
    if (temporary) router.refresh();
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (mode === "set" && !isValidPassword(password)) {
      return setError("The password must be at least 10 characters and include a letter and a number");
    }
    setPending(true);
    setError(null);
    try {
      const result = await send<{ user: UserView; temporaryPassword?: string }>(
        `/api/users/${user.id}/password`,
        "POST",
        mode === "generate" ? { generate: true } : { password },
      );
      toast.success(`Password reset for ${user.name}`);
      if (result.temporaryPassword) {
        setTemporary(result.temporaryPassword);
      } else {
        onOpenChange(false);
        router.refresh();
      }
    } catch (err) {
      setError(errorMessage(err, "Could not reset the password"));
    } finally {
      setPending(false);
    }
  }

  const options: { id: ResetMode; title: string; description: string }[] = [
    {
      id: "generate",
      title: "Generate a temporary password",
      description: "We create a strong random password and show it to you once.",
    },
    { id: "set", title: "Set a password", description: "Type a password to give them yourself." },
  ];

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent>
        {temporary ? (
          <>
            <DialogHeader>
              <DialogTitle>Temporary password for {user.name}</DialogTitle>
              <DialogDescription>
                {firstName} has been signed out everywhere and must choose a new password after signing in with this one.
              </DialogDescription>
            </DialogHeader>
            <SecretReveal label="Temporary password" value={temporary} />
            <Alert variant="warning">
              <ShieldAlert />
              <AlertTitle>This password won&apos;t be shown again</AlertTitle>
              <AlertDescription>Copy it now and share it with {firstName} privately.</AlertDescription>
            </Alert>
            <DialogFooter>
              <Button onClick={close}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={onSubmit} className="grid gap-4" noValidate>
            <DialogHeader>
              <DialogTitle>Reset password</DialogTitle>
              <DialogDescription>
                For {user.name} ({user.email}).
              </DialogDescription>
            </DialogHeader>
            <fieldset className="grid gap-2">
              <legend className="sr-only">How to reset</legend>
              {options.map((option) => (
                <label
                  key={option.id}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 transition-colors",
                    mode === option.id ? "border-primary/40 bg-primary-soft/60" : "border-border hover:bg-muted/50",
                  )}
                >
                  <input
                    type="radio"
                    name={`${uid}-mode`}
                    value={option.id}
                    checked={mode === option.id}
                    onChange={() => {
                      setMode(option.id);
                      setError(null);
                    }}
                    className="mt-0.5 size-4 accent-[var(--primary)]"
                  />
                  <span className="grid gap-0.5">
                    <span className="text-[13px] font-medium text-foreground">{option.title}</span>
                    <span className="text-xs text-muted-foreground">{option.description}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {mode === "set" ? (
              <div className="grid gap-1.5">
                <Label htmlFor={`${uid}-password`}>New password</Label>
                <PasswordInput
                  id={`${uid}-password`}
                  value={password}
                  onChange={setPassword}
                  copyable
                  autoComplete="new-password"
                  aria-describedby={`${uid}-rules`}
                  autoFocus
                />
                <PasswordRuleList value={password} id={`${uid}-rules`} />
              </div>
            ) : null}
            <Alert variant="info">
              <LogOut />
              <AlertDescription>
                {firstName} is signed out on every device right away and must choose a new password at next sign-in.
              </AlertDescription>
            </Alert>
            <FormError message={error} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending || (mode === "set" && !password)} aria-busy={pending}>
                {pending ? null : mode === "generate" ? <Sparkles aria-hidden /> : <KeyRound aria-hidden />}
                <SubmitLabel
                  pending={pending}
                  idle={mode === "generate" ? "Generate password" : "Set password"}
                  busy="Resetting…"
                />
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Deactivate / activate
// ---------------------------------------------------------------------------

export function SetActiveDialog({
  user,
  open,
  onOpenChange,
}: {
  user: DialogUser;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const deactivate = user.active;
  const firstName = user.name.split(" ")[0];

  async function confirm() {
    setPending(true);
    setError(null);
    try {
      await send(`/api/users/${user.id}`, "PATCH", { active: !deactivate });
      toast.success(deactivate ? `${user.name} was deactivated` : `${user.name} can sign in again`);
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err, deactivate ? "Could not deactivate the user" : "Could not reactivate the user"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{deactivate ? `Deactivate ${user.name}?` : `Reactivate ${user.name}?`}</DialogTitle>
          <DialogDescription>
            {deactivate
              ? `${firstName} is signed out on every device immediately and can't sign in until an administrator reactivates the account.`
              : `${firstName} will be able to sign in again with their current password, as ${user.role.name}.`}
          </DialogDescription>
        </DialogHeader>
        {deactivate ? (
          <ul className="grid gap-1.5 text-[13px] text-muted-foreground">
            <li className="flex gap-2">
              <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-subtle-foreground" />
              Payments, plans and audit history they recorded are kept.
            </li>
            <li className="flex gap-2">
              <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-subtle-foreground" />
              You can reactivate the account at any time.
            </li>
          </ul>
        ) : null}
        <FormError message={error} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button variant={deactivate ? "destructive" : "default"} onClick={confirm} disabled={pending} aria-busy={pending}>
            <SubmitLabel
              pending={pending}
              idle={deactivate ? "Deactivate user" : "Reactivate user"}
              busy={deactivate ? "Deactivating…" : "Reactivating…"}
            />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
