import Link from "next/link";
import Form from "next/form";
import { KeyRound, SearchX, UserCheck, UserX, Users } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell, SearchInput } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatCard, StatGrid } from "@/components/stat-card";
import { AddUserButton, UserActionsProvider, UserRowActions } from "@/components/users/user-actions";
import { MustChangePasswordBadge, RoleBadge, UserStatusBadge } from "@/components/users/user-badges";
import { formatDate, formatDateTime, formatRelative, initialsFor } from "@/components/users/format";
import { can } from "@/lib/permissions";
import { requirePagePermission } from "@/lib/session";
import { listUsers, type UserView } from "@/lib/services/users";
import { listAssignableRoles } from "@/lib/services/roles";
import { cn } from "cn";

export const metadata = { title: "Users" };

type Search = { q?: string; roleId?: string; status?: string };
const STATUSES = ["all", "active", "inactive"] as const;
type Status = (typeof STATUSES)[number];

export default async function UsersPage({ searchParams }: { searchParams: Promise<Search> }) {
  const actor = await requirePagePermission("user:view");
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 160) ?? "";
  const status: Status = STATUSES.includes(params.status as Status) ? (params.status as Status) : "all";
  const roleId = params.roleId?.trim().slice(0, 64) ?? "";
  const canManage = can(actor, "user:manage");
  const canViewRoles = can(actor, "role:view");

  const [everyone, users, assignableRoles] = await Promise.all([
    listUsers(actor, { status: "all" }),
    listUsers(actor, { q: q || undefined, roleId: roleId || undefined, status }),
    canManage ? listAssignableRoles(actor) : Promise.resolve([]),
  ]);

  const active = everyone.filter((user) => user.active).length;
  const mustChange = everyone.filter((user) => user.active && user.mustChangePassword).length;
  const roles = Array.from(new Map(everyone.map((user) => [user.role.id, user.role])).values()).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const filtered = Boolean(q || roleId || status !== "all");
  const statusHref = (next: Status) => {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    if (roleId) query.set("roleId", roleId);
    if (next !== "all") query.set("status", next);
    const text = query.toString();
    return text ? `/users?${text}` : "/users";
  };
  const roleHref = (role: { id: string }) => (canViewRoles ? `/roles/${role.id}` : undefined);

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Users"
        description="People who can sign in, the role each one holds, and whether their account is active."
        actions={canManage ? <AddUserButton assignableRoles={assignableRoles} /> : null}
      />

      <StatGrid className="mb-6 grid-cols-2">
        <StatCard label="Total users" value={everyone.length} icon={Users} href={statusHref("all")} />
        <StatCard label="Active" value={active} icon={UserCheck} tone="success" href={statusHref("active")} />
        <StatCard label="Inactive" value={everyone.length - active} icon={UserX} href={statusHref("inactive")} />
        <StatCard
          label="Must change password"
          value={mustChange}
          icon={KeyRound}
          tone={mustChange ? "warning" : "default"}
          hint="Active users who haven't chosen their own password yet"
        />
      </StatGrid>

      <UserActionsProvider assignableRoles={assignableRoles}>
        <DataTableShell
          toolbar={
            <Form action="/users" className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <label htmlFor="users-q" className="sr-only">
                Search users
              </label>
              <SearchInput id="users-q" name="q" defaultValue={q} placeholder="Search name or email" />
              <div className="grid grid-cols-2 gap-2 sm:flex">
                <label htmlFor="users-role" className="sr-only">
                  Role
                </label>
                <NativeSelect id="users-role" name="roleId" defaultValue={roleId} className="w-full sm:w-44" selectClassName="w-full">
                  <option value="">All roles</option>
                  {roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </NativeSelect>
                <label htmlFor="users-status" className="sr-only">
                  Status
                </label>
                <NativeSelect id="users-status" name="status" defaultValue={status} className="w-full sm:w-36" selectClassName="w-full">
                  <option value="all">Any status</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </NativeSelect>
              </div>
              <div className="flex gap-2">
                <Button type="submit" variant="outline" className="flex-1 sm:flex-none">
                  Filter
                </Button>
                {filtered ? (
                  <Link href="/users" className={cn(buttonVariants({ variant: "ghost" }), "flex-1 sm:flex-none")}>
                    Clear
                  </Link>
                ) : null}
              </div>
            </Form>
          }
          footer={
            users.length ? (
              <span className="tabular">
                {filtered
                  ? `${users.length} of ${everyone.length} ${everyone.length === 1 ? "user" : "users"}`
                  : `${users.length} ${users.length === 1 ? "user" : "users"}`}
              </span>
            ) : undefined
          }
        >
          {users.length === 0 ? (
            <EmptyState
              bare
              icon={filtered ? SearchX : Users}
              title={filtered ? "No users match these filters" : "No users yet"}
              description={filtered ? "Try a different name, role or status." : "Add someone to give them access."}
              action={
                filtered ? (
                  <Link href="/users" className={buttonVariants({ variant: "outline", size: "sm" })}>
                    Clear filters
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <>
              <ul className="divide-y divide-border md:hidden">
                {users.map((user) => (
                  <li key={user.id} className="flex items-start gap-3 px-4 py-3">
                    <UserAvatar user={user} />
                    <div className="min-w-0 flex-1">
                      <UserName user={user} />
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <RoleBadge role={user.role} href={roleHref(user.role)} />
                        <UserStatusBadge active={user.active} />
                        {user.mustChangePassword ? <MustChangePasswordBadge /> : null}
                      </div>
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        Last sign-in{" "}
                        {user.lastLoginAt ? (
                          <time dateTime={user.lastLoginAt} title={formatDateTime(user.lastLoginAt)}>
                            {formatRelative(user.lastLoginAt)}
                          </time>
                        ) : (
                          "never"
                        )}
                      </p>
                    </div>
                    <UserRowActions user={user} />
                  </li>
                ))}
              </ul>
              <Table className="min-w-[860px] max-md:hidden">
                <TableHeader>
                  <TableRow>
                    <TableHead>User</TableHead>
                    <TableHead className="w-44">Role</TableHead>
                    <TableHead className="w-64">Status</TableHead>
                    <TableHead className="w-36">Last sign-in</TableHead>
                    <TableHead className="w-32">Created</TableHead>
                    <TableHead className="w-12">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((user) => (
                    <TableRow key={user.id} className={cn(!user.active && "text-muted-foreground")}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <UserAvatar user={user} />
                          <UserName user={user} />
                        </div>
                      </TableCell>
                      <TableCell>
                        <RoleBadge role={user.role} href={roleHref(user.role)} />
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <UserStatusBadge active={user.active} />
                          {user.mustChangePassword ? <MustChangePasswordBadge /> : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-[13px] text-muted-foreground">
                        {user.lastLoginAt ? (
                          <time dateTime={user.lastLoginAt} title={formatDateTime(user.lastLoginAt)}>
                            {formatRelative(user.lastLoginAt)}
                          </time>
                        ) : (
                          <span className="text-subtle-foreground">Never</span>
                        )}
                      </TableCell>
                      <TableCell className="text-[13px] text-muted-foreground tabular">
                        <time dateTime={user.createdAt} title={formatDateTime(user.createdAt)}>
                          {formatDate(user.createdAt)}
                        </time>
                      </TableCell>
                      <TableCell className="text-right">
                        <UserRowActions user={user} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          )}
        </DataTableShell>
      </UserActionsProvider>
    </div>
  );
}

function UserAvatar({ user }: { user: UserView }) {
  return (
    <Avatar className={cn(!user.active && "bg-muted text-muted-foreground")}>
      <AvatarFallback>{initialsFor(user.name)}</AvatarFallback>
    </Avatar>
  );
}

function UserName({ user }: { user: UserView }) {
  return (
    <div className="min-w-0">
      <p className="flex min-w-0 items-center gap-1.5">
        <Link
          href={`/users/${user.id}`}
          className="truncate text-sm font-medium text-foreground outline-none hover:underline focus-visible:underline"
        >
          {user.name}
        </Link>
        {user.isSelf ? <span className="shrink-0 text-xs text-muted-foreground">(you)</span> : null}
      </p>
      <p className="truncate text-xs text-muted-foreground">{user.email}</p>
    </div>
  );
}
