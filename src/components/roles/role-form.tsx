"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/form-field";
import { SectionHeader } from "@/components/page-header";
import { FormError } from "@/components/users/user-dialogs";
import { PermissionMatrix } from "@/components/roles/permission-matrix";
import { ALL_ACTIONS, type Action } from "@/lib/permissions";
import { send } from "@/lib/client-api";
import type { RoleView } from "@/lib/services/roles";
import { cn } from "cn";

type Props = {
  /** Omit to create a new role. */
  role?: Pick<RoleView, "id" | "name" | "description" | "permissions" | "isSuperAdmin" | "isSystem">;
  grantable: readonly Action[] | "all";
  /** False renders everything read-only (no save bar). */
  editable: boolean;
};

function sameSet(a: readonly Action[], b: readonly Action[]) {
  return a.length === b.length && a.every((item) => b.includes(item));
}

export function RoleForm({ role, grantable, editable }: Props) {
  const router = useRouter();
  const uid = useId();
  const creating = !role;
  const initial = {
    name: role?.name ?? "",
    description: role?.description ?? "",
    permissions: role?.permissions ?? [],
  };
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [permissions, setPermissions] = useState<Action[]>([...initial.permissions]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const permissionsLocked = Boolean(role?.isSuperAdmin);
  const nameChanged = name.trim() !== initial.name;
  const descriptionChanged = description.trim() !== initial.description;
  const permissionsChanged = !permissionsLocked && !sameSet(permissions, initial.permissions);
  const dirty = nameChanged || descriptionChanged || permissionsChanged;
  const count = permissionsLocked ? ALL_ACTIONS.length : permissions.length;

  useEffect(() => {
    if (!dirty || !editable) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    // In-app links (sidebar, breadcrumbs) navigate without unloading the page, so
    // beforeunload never fires for them: ask before following one. Capture phase, so
    // this runs before next/link's own click handler.
    const guardLinks = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (!window.confirm("You have unsaved changes to this role. Leave without saving them?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", guardLinks, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", guardLinks, true);
    };
  }, [dirty, editable]);

  function discard() {
    if (creating) {
      router.push("/roles");
      return;
    }
    setName(initial.name);
    setDescription(initial.description);
    setPermissions([...initial.permissions]);
    setError(null);
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (name.trim().length < 2) return setError("Give the role a name (at least 2 characters)");
    setPending(true);
    setError(null);
    try {
      if (!role) {
        const created = await send<RoleView>("/api/roles", "POST", {
          name: name.trim(),
          description: description.trim(),
          permissions,
        });
        toast.success(`Created the ${created.name} role`);
        router.push(`/roles/${created.id}`);
        router.refresh();
        return;
      }
      const body: Record<string, unknown> = {};
      if (nameChanged) body.name = name.trim();
      if (descriptionChanged) body.description = description.trim();
      if (permissionsChanged) body.permissions = permissions;
      await send<RoleView>(`/api/roles/${role.id}`, "PATCH", body);
      toast.success("Role saved");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the role");
    } finally {
      setPending(false);
    }
  }

  return (
    // Typing clears the last submit error, so it never contradicts what's now entered.
    <form onSubmit={onSubmit} onChange={() => setError(null)} noValidate>
      <section className="grid max-w-3xl gap-4" aria-labelledby={`${uid}-details`}>
        <h2 id={`${uid}-details`} className="text-sm leading-6 font-semibold text-foreground">
          Details
        </h2>
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <FormField label="Name" htmlFor={`${uid}-name`} hint={editable ? "Shown in the user list and role picker." : undefined}>
            <Input
              id={`${uid}-name`}
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={60}
              required
              readOnly={!editable}
              disabled={!editable}
              placeholder="e.g. Payments reviewer"
              autoFocus={creating}
            />
          </FormField>
          <FormField label="Description" htmlFor={`${uid}-description`} optional={editable}>
            <Textarea
              id={`${uid}-description`}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={300}
              rows={2}
              readOnly={!editable}
              disabled={!editable}
              placeholder="What this role is for"
              className="min-h-9"
            />
          </FormField>
        </div>
      </section>

      <section className="mt-8 border-t border-border pt-6" aria-label="Permissions">
        <SectionHeader
          title="Permissions"
          description={
            editable && !permissionsLocked
              ? "Some permissions turn on others they depend on."
              : undefined
          }
          actions={
            <span className="tabular text-[13px] text-muted-foreground">
              <span className="font-medium text-foreground">{count}</span> of {ALL_ACTIONS.length} permissions
            </span>
          }
        />
        <PermissionMatrix
          value={permissions}
          onChange={editable && !permissionsLocked ? setPermissions : undefined}
          grantable={grantable}
          readOnly={!editable}
          allLocked={permissionsLocked}
        />
      </section>

      {editable ? (
        <div
          className={cn(
            "z-20 mt-6 flex flex-col gap-3 border-t border-border py-3 sm:flex-row sm:items-center sm:justify-between",
            creating || dirty || error
              ? "sticky bottom-0 -mx-4 bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/85 sm:-mx-6 sm:px-6"
              : null,
          )}
        >
          <div className="min-w-0 text-[13px]" aria-live="polite">
            {error ? (
              <FormError message={error} />
            ) : creating ? (
              <span className="text-muted-foreground">
                {permissions.length
                  ? `${permissions.length} ${permissions.length === 1 ? "permission" : "permissions"} selected`
                  : "No permissions selected yet"}
              </span>
            ) : dirty ? (
              <span className="font-medium text-warning">Unsaved changes</span>
            ) : (
              <span className="text-muted-foreground">All changes saved</span>
            )}
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={discard}
              disabled={pending || (!creating && !dirty)}
              className="flex-1 sm:flex-none"
            >
              {creating ? "Cancel" : "Discard"}
            </Button>
            <Button type="submit" disabled={pending || (!creating && !dirty)} aria-busy={pending} className="flex-1 sm:flex-none">
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {pending ? "Saving…" : creating ? "Create role" : "Save changes"}
            </Button>
          </div>
        </div>
      ) : null}
    </form>
  );
}
