import Link from "next/link";
import { Plus, ShieldCheck, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { DeleteRoleButton } from "@/components/roles/delete-role-button";
import { roleDeleteBlocker } from "@/components/roles/role-rules";
import { ALL_ACTIONS, can, PERMISSION_MODULES } from "@/lib/permissions";
import { requirePagePermission } from "@/lib/session";
import { listRoles, type RoleView } from "@/lib/services/roles";

export const metadata = { title: "Roles" };

export default async function RolesPage() {
  const actor = await requirePagePermission("role:view");
  const roles = await listRoles(actor);
  const canManageRoles = can(actor, "role:manage");
  const canViewUsers = can(actor, "user:view");
  const custom = roles.filter((role) => !role.isSystem).length;

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Roles"
        description="A role is a set of permissions. Each user holds one role; changing a role changes access for everyone who holds it."
        actions={
          canManageRoles ? (
            <Link href="/roles/new" className={buttonVariants()}>
              <Plus aria-hidden />
              Create role
            </Link>
          ) : null
        }
      />

      <p className="mb-3 text-[13px] text-muted-foreground tabular">
        {roles.length} {roles.length === 1 ? "role" : "roles"} · {roles.length - custom} system · {custom} custom
      </p>

      {roles.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="No roles yet" />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {roles.map((role) => (
            <RoleCard
              key={role.id}
              role={role}
              canViewUsers={canViewUsers}
              showDelete={canManageRoles}
              deleteBlocker={roleDeleteBlocker(actor, role)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function RoleCard({
  role,
  canViewUsers,
  showDelete,
  deleteBlocker,
}: {
  role: RoleView;
  canViewUsers: boolean;
  showDelete: boolean;
  deleteBlocker: string | null;
}) {
  const total = ALL_ACTIONS.length;
  const share = Math.round((role.permissions.length / total) * 100);
  const modules = PERMISSION_MODULES.filter((module) =>
    module.actions.some((info) => role.permissions.includes(info.action)),
  ).map((module) => module.label);
  const usersLabel = `${role.userCount} ${role.userCount === 1 ? "user" : "users"}`;

  return (
    <article className="flex min-w-0 flex-col rounded-lg border border-border bg-card shadow-xs">
      <div className="flex-1 p-4">
        <div className="flex items-start justify-between gap-3">
          <h2 className="min-w-0 text-[15px] leading-snug font-semibold tracking-[-0.01em]">
            <Link href={`/roles/${role.id}`} className="outline-none hover:underline focus-visible:underline">
              {role.name}
            </Link>
          </h2>
          <div className="flex shrink-0 gap-1.5">
            {role.isSuperAdmin ? (
              <Badge variant="primary">
                <ShieldCheck aria-hidden />
                Full access
              </Badge>
            ) : null}
            {role.isSystem ? <Badge variant="secondary">System</Badge> : <Badge variant="outline">Custom</Badge>}
          </div>
        </div>
        <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">
          {role.description || <span className="text-subtle-foreground">No description</span>}
        </p>

        <div className="mt-4">
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="text-muted-foreground">
              <span className="font-medium text-foreground tabular">{role.permissions.length}</span> of{" "}
              <span className="tabular">{total}</span> permissions
            </span>
            <span className="tabular text-subtle-foreground">{share}%</span>
          </div>
          <div
            className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"
            role="meter"
            aria-label={`${role.name} permissions`}
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={role.permissions.length}
          >
            <div
              className={role.isSuperAdmin ? "h-full rounded-full bg-primary" : "h-full rounded-full bg-primary/60"}
              style={{ width: `${share}%` }}
            />
          </div>
          <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
            {modules.length ? modules.join(" · ") : "No access to any module"}
          </p>
        </div>
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/40 px-4 py-2.5">
        {canViewUsers && role.userCount > 0 ? (
          <Link
            href={`/users?roleId=${role.id}`}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-foreground hover:underline"
          >
            <Users className="size-3.5 text-muted-foreground" aria-hidden />
            {usersLabel}
          </Link>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <Users className="size-3.5" aria-hidden />
            {usersLabel}
          </span>
        )}
        <div className="flex gap-2">
          {showDelete ? <DeleteRoleButton role={role} blocker={deleteBlocker} /> : null}
          <Link href={`/roles/${role.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
            {role.canEdit ? "Edit" : "View"}
          </Link>
        </div>
      </footer>
    </article>
  );
}
