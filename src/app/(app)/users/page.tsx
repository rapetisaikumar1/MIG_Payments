import Link from "next/link";
import Form from "next/form";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell, SearchInput, ToolbarGroup, toolbarClasses } from "@/components/data-table-shell";
import { SegmentedLinks } from "@/components/link-tabs";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { AddUserButton, UserActionsProvider, UserRowActions } from "@/components/users/user-actions";
import { MustChangePasswordBadge, RoleBadge, UserStatusBadge } from "@/components/users/user-badges";
import { formatDate, formatDateTime, formatRelative, initialsFor } from "@/components/users/format";
import { can } from "@/lib/permissions";
import { loadEarly, requirePagePermission } from "@/lib/session";
import { listUsers, type UserView } from "@/lib/services/users";
import { listAssignableRoles } from "@/lib/services/roles";
import { firstParams, type SearchParamValue } from "@/lib/search-params";
import { cn } from "cn";

export const metadata = { title: "Users" };

type Search = Partial<Record<"q" | "roleId" | "status", SearchParamValue>>;
const STATUSES = ["all", "active", "inactive"] as const;
type Status = (typeof STATUSES)[number];

export default async function UsersPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = firstParams(await searchParams, ["q", "roleId", "status"] as const);
  const q = params.q?.trim().slice(0, 160) ?? "";
  const status: Status = STATUSES.includes(params.status as Status) ? (params.status as Status) : "all";
  const roleId = params.roleId?.trim().slice(0, 64) ?? "";
  const filtered = Boolean(q || roleId || status !== "all");
  // The lists load alongside the session check and are returned only once it has passed.
  // The role list is loaded for everyone but used only by users who may manage users.
  const check = requirePagePermission("user:view");
  const rolesLoad = loadEarly(listAssignableRoles(check));
  const [everyone, filteredUsers] = await Promise.all([
    listUsers(check, { status: "all" }),
    // Unfiltered, the list is everyone (same query and order), so don't load it twice.
    filtered ? listUsers(check, { q: q || undefined, roleId: roleId || undefined, status }) : null,
  ]);
  const actor = await check;
  const canManage = can(actor, "user:manage");
  const canViewRoles = can(actor, "role:view");
  const assignableRoles = canManage ? await rolesLoad : [];
  const users = filteredUsers ?? everyone;

  const active = everyone.filter((user) => user.active).length;
  const mustChange = everyone.filter((user) => user.active && user.mustChangePassword).length;
  const roles = Array.from(new Map(everyone.map((user) => [user.role.id, user.role])).values()).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const statusHref = (next: Status) => {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    if (roleId) query.set("roleId", roleId);
    if (next !== "all") query.set("status", next);
    const text = query.toString();
    return text ? `/users?${text}` : "/users";
  };
  const roleHref = (role: { id: string }) => (canViewRoles ? `/roles/${role.id}` : undefined);

  const segments: { id: Status; label: string; count: number }[] = [
    { id: "all", label: "All", count: everyone.length },
    { id: "active", label: "Active", count: active },
    { id: "inactive", label: "Inactive", count: everyone.length - active },
  ];

  return (
    <div>
      <PageHeader title="Users" actions={canManage ? <AddUserButton assignableRoles={assignableRoles} /> : null} />

      <UserActionsProvider assignableRoles={assignableRoles}>
        <DataTableShell
          toolbar={
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedLinks
                label="Filter by status"
                active={status}
                items={segments.map((segment) => ({ ...segment, href: statusHref(segment.id) }))}
                className="max-sm:w-full"
              />
              {/* Keyed by the applied filters: the fields are uncontrolled, so without a remount a
                  client-side "Clear" would leave the old role selected and Filter would re-apply it. */}
              <Form key={`${q}|${roleId}|${status}`} action="/users" className={cn(toolbarClasses, "max-sm:w-full")}>
                <label htmlFor="users-q" className="sr-only">
                  Search users
                </label>
                <SearchInput id="users-q" name="q" defaultValue={q} placeholder="Search name or email" />
                {status !== "all" ? <input type="hidden" name="status" value={status} /> : null}
                <label htmlFor="users-role" className="sr-only">
                  Role
                </label>
                <NativeSelect id="users-role" name="roleId" defaultValue={roleId} className="sm:w-44" selectClassName="w-full">
                  <option value="">All roles</option>
                  {roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </NativeSelect>
                <ToolbarGroup>
                  <Button type="submit" variant="outline">
                    Filter
                  </Button>
                  {filtered ? (
                    <Link href="/users" className={buttonVariants({ variant: "ghost" })}>
                      Clear
                    </Link>
                  ) : null}
                </ToolbarGroup>
              </Form>
            </div>
          }
          footer={
            users.length ? (
              <>
                <span className="tabular">
                  {filtered
                    ? `${users.length} of ${everyone.length} ${everyone.length === 1 ? "user" : "users"}`
                    : `${users.length} ${users.length === 1 ? "user" : "users"}`}
                </span>
                {mustChange ? (
                  <span className="text-warning tabular" title="Active users who haven't chosen their own password yet">
                    {mustChange} must change password
                  </span>
                ) : null}
              </>
            ) : undefined
          }
        >
          {users.length === 0 ? (
            <EmptyState
              bare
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
              <ul className="divide-y divide-border xl:hidden">
                {users.map((user) => (
                  <li key={user.id} className="flex items-start gap-3 py-2.5 pr-2 pl-4">
                    <UserAvatar user={user} className="mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <UserName user={user} />
                      <p className="truncate text-xs text-muted-foreground" title={user.email}>{user.email}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <RoleBadge role={user.role} href={roleHref(user.role)} />
                        <UserStatusBadge active={user.active} />
                        {user.mustChangePassword ? <MustChangePasswordBadge /> : null}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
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
              <Table className="min-w-[900px] max-xl:hidden">
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead className="w-40">Role</TableHead>
                    <TableHead className="w-56">Status</TableHead>
                    <TableHead className="w-32">Last sign-in</TableHead>
                    <TableHead className="w-32">Created</TableHead>
                    <TableHead className="w-10">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((user) => (
                    <TableRow key={user.id}>
                      <TableCell className="max-w-44 min-[1400px]:max-w-64">
                        <div className="flex items-center gap-2.5">
                          <UserAvatar user={user} />
                          <UserName user={user} />
                        </div>
                      </TableCell>
                      <TableCell className="max-w-44 truncate text-muted-foreground min-[1400px]:max-w-64" title={user.email}>{user.email}</TableCell>
                      <TableCell>
                        <RoleBadge role={user.role} href={roleHref(user.role)} />
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <UserStatusBadge active={user.active} />
                          {user.mustChangePassword ? <MustChangePasswordBadge /> : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {user.lastLoginAt ? (
                          <time dateTime={user.lastLoginAt} title={formatDateTime(user.lastLoginAt)}>
                            {formatRelative(user.lastLoginAt)}
                          </time>
                        ) : (
                          <span>Never</span>
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground tabular">
                        <time dateTime={user.createdAt} title={formatDateTime(user.createdAt)}>
                          {formatDate(user.createdAt)}
                        </time>
                      </TableCell>
                      <TableCell className="py-1 pr-2! text-right">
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

function UserAvatar({ user, className }: { user: UserView; className?: string }) {
  return (
    <Avatar size="sm" className={cn(!user.active && "bg-muted text-subtle-foreground", className)}>
      <AvatarFallback>{initialsFor(user.name)}</AvatarFallback>
    </Avatar>
  );
}

function UserName({ user }: { user: UserView }) {
  return (
    <p className="flex min-w-0 items-center gap-1.5">
      <Link
        href={`/users/${user.id}`}
        className={cn(
          "truncate font-medium outline-none hover:underline focus-visible:underline",
          user.active ? "text-foreground" : "text-muted-foreground",
        )}
        title={user.name}
      >
        {user.name}
      </Link>
      {user.isSelf ? <span className="shrink-0 text-xs text-muted-foreground">(you)</span> : null}
    </p>
  );
}
