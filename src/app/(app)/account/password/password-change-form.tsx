"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/form-field";
import { PasswordInput, PasswordRuleList } from "@/components/users/password-input";
import { FormError } from "@/components/users/user-dialogs";
import { isValidPassword } from "@/components/users/password";
import { send } from "@/lib/client-api";

export function PasswordChangeForm({ homePath, required }: { homePath: string; required: boolean }) {
  const router = useRouter();
  const uid = useId();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const mismatch = confirm.length > 0 && confirm !== next;
  const reused = next.length > 0 && next === current;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current) return setError("Enter your current password");
    if (!isValidPassword(next)) return setError("Your new password must be at least 10 characters and include a letter and a number");
    if (reused) return setError("Choose a password you are not using now");
    if (next !== confirm) return setError("The new passwords do not match");
    setPending(true);
    setError(null);
    try {
      await send("/api/account/password", "POST", { currentPassword: current, newPassword: next });
      toast.success(required ? "Password set. Welcome to MiG Payments." : "Password changed. Other devices were signed out.");
      // Clear the form: when this page is also the person's home page (a role with no page
      // permissions), the navigation below keeps this component mounted.
      setCurrent("");
      setNext("");
      setConfirm("");
      setPending(false);
      // The API re-issued this device's session cookie; refresh so the layout re-reads it.
      router.replace(homePath);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change your password");
      setPending(false);
    }
  }

  return (
    // Any edit clears the last submit error, so it never contradicts what's now typed.
    <form onSubmit={onSubmit} onChange={() => setError(null)} noValidate>
      <div className="grid gap-4">
        <FormField label="Current password" htmlFor={`${uid}-current`} hint={required ? "The password you just signed in with." : undefined}>
          <PasswordInput
            id={`${uid}-current`}
            value={current}
            onChange={setCurrent}
            autoComplete="current-password"
            required
            autoFocus
          />
        </FormField>
        <div className="grid gap-1.5">
          <FormField label="New password" htmlFor={`${uid}-new`} error={reused ? "Choose a password you are not using now." : undefined}>
            <PasswordInput
              id={`${uid}-new`}
              value={next}
              onChange={setNext}
              autoComplete="new-password"
              aria-describedby={`${uid}-rules`}
              aria-invalid={reused || undefined}
              required
            />
          </FormField>
          <PasswordRuleList value={next} id={`${uid}-rules`} />
        </div>
        <FormField
          label="Confirm new password"
          htmlFor={`${uid}-confirm`}
          error={mismatch ? "Doesn't match the new password." : undefined}
        >
          <PasswordInput
            id={`${uid}-confirm`}
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
            aria-invalid={mismatch || undefined}
            required
          />
        </FormField>
        <FormError message={error} />
      </div>
      <div className="mt-6 flex justify-end gap-2 border-t border-border pt-4">
        {required ? null : (
          <Button type="button" variant="outline" onClick={() => router.push(homePath)} disabled={pending}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {pending ? "Saving…" : required ? "Set new password" : "Change password"}
        </Button>
      </div>
    </form>
  );
}
