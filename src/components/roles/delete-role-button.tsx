"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormError } from "@/components/users/user-dialogs";
import { send } from "@/lib/client-api";

/**
 * Delete with confirmation. When `blocker` is set the button is disabled and the
 * reason is shown as a tooltip (and to screen readers).
 */
export function DeleteRoleButton({
  role,
  blocker,
  redirectTo,
  size = "sm",
}: {
  role: { id: string; name: string };
  blocker?: string | null;
  redirectTo?: string;
  size?: "sm" | "default";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setPending(true);
    setError(null);
    try {
      await send(`/api/roles/${role.id}`, "DELETE");
      toast.success(`Deleted the ${role.name} role`);
      setOpen(false);
      if (redirectTo) router.push(redirectTo);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the role");
    } finally {
      setPending(false);
    }
  }

  if (blocker) {
    return (
      <span title={blocker} className="inline-flex cursor-not-allowed">
        <Button variant="destructive-outline" size={size} disabled aria-describedby={`delete-${role.id}-why`}>
          <Trash2 aria-hidden />
          Delete
        </Button>
        <span id={`delete-${role.id}-why`} className="sr-only">
          {blocker}
        </span>
      </span>
    );
  }

  return (
    <>
      <Button variant="destructive-outline" size={size} onClick={() => setOpen(true)}>
        <Trash2 aria-hidden />
        Delete
      </Button>
      <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete the {role.name} role?</DialogTitle>
            <DialogDescription>
              Nobody holds this role, so no one loses access. The deletion is recorded in the audit log and can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={confirm} disabled={pending} aria-busy={pending}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {pending ? "Deleting…" : "Delete role"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
