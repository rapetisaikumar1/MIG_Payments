import Link from "next/link";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { DeleteRoleButton } from "@/components/roles/delete-role-button";
import { roleDeleteBlocker } from "@/components/roles/role-rules";
import { ALL_ACTIONS, can, PERMISSION_MODULES } from "@/lib/permissions";
import { requirePagePermission } from "@/lib/session";
import { listRoles, type RoleView } from "@/lib/services/roles";

export const metadata = { title: "Roles" };

export default async function RolesPage() {
  const check = requirePagePermission("role:view");
  // The list loads alongside the session check and is returned only once it has passed.
  const roles = await listRoles(check);
  const actor = await check;
  const canManageRoles = can(actor, "role:manage");
  const canViewUsers = can(actor, "user:view");
  const custom = roles.filter((role) => !role.isSystem).length;
  const total = ALL_ACTIONS.length;

  return (
    <div>
      <PageHeader
        title="Roles"
        description="Each user holds one role; changing a role changes access for everyone who holds it."
        actions={
          canManageRoles ? (
            <Link href="/roles/new" className={buttonVariants()}>
              <Plus aria-hidden />
              Create role
            </Link>
          ) : null
        }
      />

      <DataTableShell
        footer={
          roles.length ? (
            <span className="tabular">
              {roles.length} {roles.length === 1 ? "role" : "roles"} · {roles.length - custom} system · {custom} custom
            </span>
          ) : undefined
        }
      >
        {roles.length === 0 ? (
          <EmptyState bare title="No roles yet" />
        ) : (
          <>
            <ul className="divide-y divide-border md:hidden">
              {roles.map((role) => (
                <li key={role.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <RoleName role={role} />
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {role.description || <span>No description</span>}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground tabular">
                        {role.permissions.length} of {total} permissions ·{" "}
                        <RoleUsers role={role} canViewUsers={canViewUsers} />
                      </p>
                    </div>
                    <RoleActions role={role} showDelete={canManageRoles} deleteBlocker={roleDeleteBlocker(actor, role)} />
                  </div>
                </li>
              ))}
            </ul>
            <Table className="min-w-[720px] max-md:hidden">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-64">Role</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="w-32 text-right">Permissions</TableHead>
                  <TableHead className="w-24 text-right">Users</TableHead>
                  <TableHead className="w-40">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {roles.map((role) => (
                  <TableRow key={role.id}>
                    <TableCell>
                      <RoleName role={role} />
                    </TableCell>
                    <TableCell className="max-w-0 truncate text-muted-foreground" title={role.description || undefined}>
                      {role.description || <span>No description</span>}
                    </TableCell>
                    <TableCell className="text-right tabular" title={moduleSummary(role)}>
                      {role.permissions.length}
                      <span className="text-muted-foreground"> of {total}</span>
                    </TableCell>
                    <TableCell className="text-right tabular">
                      <RoleUsers role={role} canViewUsers={canViewUsers} compact />
                    </TableCell>
                    <TableCell className="py-1">
                      <RoleActions role={role} showDelete={canManageRoles} deleteBlocker={roleDeleteBlocker(actor, role)} />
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

function moduleSummary(role: RoleView) {
  const modules = PERMISSION_MODULES.filter((module) =>
    module.actions.some((info) => role.permissions.includes(info.action)),
  ).map((module) => module.label);
  return modules.length ? modules.join(" · ") : "No access to any module";
}

function RoleName({ role }: { role: RoleView }) {
  return (
    // Phones wrap the name (next to the row buttons it would truncate to a few letters).
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 md:flex-nowrap">
      <Link href={`/roles/${role.id}`} className="min-w-0 font-medium text-foreground outline-none [overflow-wrap:anywhere] hover:underline focus-visible:underline md:truncate" title={role.name}>
        {role.name}
      </Link>
      {role.isSystem ? <Badge variant="secondary">System</Badge> : <Badge variant="outline">Custom</Badge>}
      {role.isSuperAdmin ? <Badge variant="primary">Full access</Badge> : null}
    </div>
  );
}

function RoleUsers({ role, canViewUsers, compact = false }: { role: RoleView; canViewUsers: boolean; compact?: boolean }) {
  const label = compact ? String(role.userCount) : `${role.userCount} ${role.userCount === 1 ? "user" : "users"}`;
  if (canViewUsers && role.userCount > 0) {
    return (
      <Link
        href={`/users?roleId=${role.id}`}
        className="text-foreground hover:underline"
        aria-label={`${role.userCount} ${role.userCount === 1 ? "user" : "users"} with the ${role.name} role`}
      >
        {label}
      </Link>
    );
  }
  return <span className={role.userCount ? undefined : "text-muted-foreground"}>{label}</span>;
}

/** Edit/View link plus Delete for custom roles (system roles can never be deleted, so it's hidden). */
function RoleActions({
  role,
  showDelete,
  deleteBlocker,
}: {
  role: RoleView;
  showDelete: boolean;
  deleteBlocker: string | null;
}) {
  return (
    <div className="flex shrink-0 items-center justify-end gap-2">
      {showDelete && !role.isSystem && !role.isSuperAdmin ? <DeleteRoleButton role={role} blocker={deleteBlocker} /> : null}
      <Link href={`/roles/${role.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
        {role.canEdit ? "Edit" : "View"}
      </Link>
    </div>
  );
}
