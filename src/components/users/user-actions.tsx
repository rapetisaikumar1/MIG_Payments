"use client";

import { createContext, useCallback, useContext, useState } from "react";
import Link from "next/link";
import { Eye, KeyRound, MoreHorizontal, Pencil, Power, PowerOff, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AddUserDialog,
  EditUserDialog,
  ResetPasswordDialog,
  SetActiveDialog,
  type DialogUser,
} from "@/components/users/user-dialogs";
import type { AssignableRole } from "@/lib/services/roles";

type DialogKind = "edit" | "reset" | "active";
type DialogState = { kind: DialogKind; user: DialogUser; open: boolean; key: number };

const UserActionsContext = createContext<((kind: DialogKind, user: DialogUser) => void) | null>(null);

/**
 * Renders the edit / reset / (de)activate dialogs once for a page and lets any
 * row menu or action bar inside it open them.
 */
export function UserActionsProvider({
  assignableRoles,
  children,
}: {
  assignableRoles: readonly AssignableRole[];
  children: React.ReactNode;
}) {
  const [state, setState] = useState<DialogState | null>(null);
  const openDialog = useCallback((kind: DialogKind, user: DialogUser) => {
    setState((current) => ({ kind, user, open: true, key: (current?.key ?? 0) + 1 }));
  }, []);
  const onOpenChange = (open: boolean) => setState((current) => (current ? { ...current, open } : current));

  return (
    <UserActionsContext.Provider value={openDialog}>
      {children}
      {state?.kind === "edit" ? (
        <EditUserDialog
          key={state.key}
          user={state.user}
          open={state.open}
          onOpenChange={onOpenChange}
          assignableRoles={assignableRoles}
        />
      ) : null}
      {state?.kind === "reset" ? (
        <ResetPasswordDialog key={state.key} user={state.user} open={state.open} onOpenChange={onOpenChange} />
      ) : null}
      {state?.kind === "active" ? (
        <SetActiveDialog key={state.key} user={state.user} open={state.open} onOpenChange={onOpenChange} />
      ) : null}
    </UserActionsContext.Provider>
  );
}

function useOpenDialog() {
  const open = useContext(UserActionsContext);
  if (!open) throw new Error("User actions must be rendered inside <UserActionsProvider>");
  return open;
}

/** Row menu for the users table. Only offers what the signed-in user may do. */
export function UserRowActions({ user, showView = true }: { user: DialogUser; showView?: boolean }) {
  const open = useOpenDialog();
  const manage = user.canManage;
  const others = manage && !user.isSelf;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${user.name}`} />}
        className="text-muted-foreground data-popup-open:bg-muted data-popup-open:text-foreground"
      >
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-48">
        {showView ? (
          <DropdownMenuLinkItem render={<Link href={`/users/${user.id}`} />}>
            <Eye />
            View details
          </DropdownMenuLinkItem>
        ) : null}
        {manage ? (
          <DropdownMenuItem onClick={() => open("edit", user)}>
            <Pencil />
            Edit{user.isSelf ? " your details" : ""}
          </DropdownMenuItem>
        ) : null}
        {others ? (
          <>
            <DropdownMenuItem onClick={() => open("reset", user)}>
              <KeyRound />
              Reset password
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {user.active ? (
              <DropdownMenuItem variant="destructive" onClick={() => open("active", user)}>
                <PowerOff />
                Deactivate
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => open("active", user)}>
                <Power />
                Reactivate
              </DropdownMenuItem>
            )}
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Buttons for the user detail page header. */
export function UserActionBar({ user }: { user: DialogUser }) {
  const open = useOpenDialog();
  if (!user.canManage) return null;
  const others = !user.isSelf;
  return (
    <>
      <Button variant="outline" onClick={() => open("edit", user)}>
        <Pencil aria-hidden />
        Edit
      </Button>
      {others ? (
        <>
          <Button variant="outline" onClick={() => open("reset", user)}>
            <KeyRound aria-hidden />
            Reset password
          </Button>
          {user.active ? (
            <Button variant="destructive-outline" onClick={() => open("active", user)}>
              <PowerOff aria-hidden />
              Deactivate
            </Button>
          ) : (
            <Button variant="outline" onClick={() => open("active", user)}>
              <Power aria-hidden />
              Reactivate
            </Button>
          )}
        </>
      ) : null}
    </>
  );
}

export function AddUserButton({ assignableRoles }: { assignableRoles: readonly AssignableRole[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <UserPlus aria-hidden />
        Add user
      </Button>
      <AddUserDialog open={open} onOpenChange={setOpen} assignableRoles={assignableRoles} />
    </>
  );
}
