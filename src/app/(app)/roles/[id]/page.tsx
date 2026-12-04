import Link from "next/link";
import { notFound } from "next/navigation";
import { Lock, ShieldCheck } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { DataTableShell } from "@/components/data-table-shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { DeleteRoleButton } from "@/components/roles/delete-role-button";
import { RoleForm } from "@/components/roles/role-form";
import { roleDeleteBlocker, roleEditBlocker } from "@/components/roles/role-rules";
import { MustChangePasswordBadge, UserStatusBadge } from "@/components/users/user-badges";
import { formatDateTime, formatRelative, initialsFor } from "@/components/users/format";
import { NotFoundError } from "@/lib/errors";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getSession, loadEarly, requirePagePermission, type SessionUser } from "@/lib/session";
import { getRole, type RoleView } from "@/lib/services/roles";
import { listUsers, type UserView } from "@/lib/services/users";
import { cn } from "cn";

async function loadRole(actor: Promise<SessionUser>, id: string): Promise<RoleView> {
  try {
    return await getRole(actor, id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Started alongside the session check; used only once the check has passed.
  const roleLoad = loadEarly(prisma.role.findUnique({ where: { id }, select: { name: true } }));
  const actor = await getSession();
  if (!actor || actor.mustChangePassword || !can(actor, "role:view")) return { title: "Role" };
  const role = await roleLoad;
  return { title: role ? `${role.name} role` : "Role" };
}

export default async function RolePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // The role and its users load alongside the session check and are returned only once it
  // has passed. The user list is used only if the role exists (its id is the one asked for)
  // and the viewer may see users.
  const check = requirePagePermission("role:view");
  const usersLoad = loadEarly(listUsers(check, { roleId: id, status: "all" }));
  const role = await loadRole(check, id);
  const actor = await check;
  const canViewUsers = can(actor, "user:view");
  const users = canViewUsers ? await usersLoad : [];
  const editBlocker = roleEditBlocker(actor, role);
  const showDelete = can(actor, "role:manage") && !role.isSystem;

  return (
    <div>
      <PageHeader
        eyebrow={<Breadcrumbs items={[{ label: "Roles", href: "/roles" }, { label: role.name }]} />}
        title={
          <>
            {role.name}
            {role.isSystem ? <Badge variant="secondary">System</Badge> : <Badge variant="outline">Custom</Badge>}
            {role.isSuperAdmin ? <Badge variant="primary">Full access</Badge> : null}
          </>
        }
        meta={
          <span>
            {role.userCount} {role.userCount === 1 ? "user holds" : "users hold"} this role
            <span className="px-1.5 text-subtle-foreground">·</span>
            Last changed{" "}
            <time dateTime={role.updatedAt} title={formatDateTime(role.updatedAt)}>
              {formatRelative(role.updatedAt)}
            </time>
          </span>
        }
        actions={
          showDelete ? (
            <DeleteRoleButton role={role} blocker={roleDeleteBlocker(actor, role)} redirectTo="/roles" size="default" />
          ) : null
        }
      />

      <div className="mb-6 grid gap-3 empty:hidden">
        {role.isSuperAdmin ? (
          <Alert variant="info">
            <ShieldCheck />
            <AlertTitle>Super Admin always has every permission</AlertTitle>
            <AlertDescription>
              Its permissions can&apos;t be changed, and new permissions are added to it automatically.
              {role.canEdit ? " You can still rename it or change its description." : ""}
            </AlertDescription>
          </Alert>
        ) : null}
        {editBlocker && !role.isSuperAdmin ? (
          <Alert variant="default">
            <Lock />
            <AlertTitle>View only</AlertTitle>
            <AlertDescription>{editBlocker}</AlertDescription>
          </Alert>
        ) : null}
        {role.isSystem && !role.isSuperAdmin && role.canEdit ? (
          <Alert variant="default">
            <Lock />
            <AlertDescription>
              This is a built-in role. You can change its name, description and permissions, but it can&apos;t be deleted.
            </AlertDescription>
          </Alert>
        ) : null}
      </div>

      <RoleForm
        key={role.updatedAt}
        role={role}
        grantable={actor.isSuperAdmin ? "all" : actor.permissions}
        editable={role.canEdit}
      />

      <DataTableShell
        className="mt-8"
        title={
          <>
            Users with this role
            <Badge variant="secondary" className="tabular">
              {role.userCount}
            </Badge>
          </>
        }
        description={
          role.userCount
            ? "Changes to this role apply to these people the next time they load a page."
            : "Nobody holds this role yet."
        }
        actions={
          canViewUsers && role.userCount ? (
            <Link href={`/users?roleId=${role.id}`} className="text-[13px] font-medium text-primary hover:underline">
              Open in Users
            </Link>
          ) : null
        }
      >
        {!canViewUsers ? (
          <EmptyState
            bare
            title={`${role.userCount} ${role.userCount === 1 ? "user" : "users"}`}
            description="You need permission to view users to see who they are."
            className="py-8"
          />
        ) : users.length === 0 ? (
          <EmptyState
            bare
            title="No users"
            description={
              can(actor, "user:manage") ? (
                <>
                  Assign this role from the <Link href="/users" className="font-medium text-primary hover:underline">Users</Link> page.
                </>
              ) : undefined
            }
            className="py-8"
          />
        ) : (
          <>
            <ul className="divide-y divide-border xl:hidden">
              {users.map((user) => (
                <li key={user.id} className="flex items-start gap-3 px-4 py-2.5">
                  <Avatar size="sm" className={cn("mt-0.5", !user.active && "bg-muted text-subtle-foreground")}>
                    <AvatarFallback>{initialsFor(user.name)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <RoleUserName user={user} />
                    <p className="truncate text-xs text-muted-foreground" title={user.email}>{user.email}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <UserStatusBadge active={user.active} />
                      {user.mustChangePassword ? <MustChangePasswordBadge /> : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <Table className="min-w-[720px] max-xl:hidden">
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead className="w-60">Status</TableHead>
                  <TableHead className="w-36">Last sign-in</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <Avatar size="sm" className={user.active ? undefined : "bg-muted text-subtle-foreground"}>
                          <AvatarFallback>{initialsFor(user.name)}</AvatarFallback>
                        </Avatar>
                        <RoleUserName user={user} />
                      </div>
                    </TableCell>
                    <TableCell className="max-w-72 truncate text-muted-foreground" title={user.email}>{user.email}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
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
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </DataTableShell>
    </div>
  );
}

function RoleUserName({ user }: { user: UserView }) {
  return (
    <p className="flex min-w-0 items-center gap-1.5">
      <Link
        href={`/users/${user.id}`}
        className={cn("truncate font-medium hover:underline", user.active ? "text-foreground" : "text-muted-foreground")}
      >
        {user.name}
      </Link>
      {user.isSelf ? <span className="shrink-0 text-xs text-muted-foreground">(you)</span> : null}
    </p>
  );
}
