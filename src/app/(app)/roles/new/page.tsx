import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageHeader } from "@/components/page-header";
import { RoleForm } from "@/components/roles/role-form";
import { requirePagePermission } from "@/lib/session";

export const metadata = { title: "Create role" };

export default async function NewRolePage() {
  const actor = await requirePagePermission("role:manage");
  return (
    <div>
      <PageHeader
        eyebrow={<Breadcrumbs items={[{ label: "Roles", href: "/roles" }, { label: "New role" }]} />}
        title="Create role"
        description={
          actor.isSuperAdmin
            ? "Name the role and pick its permissions. You can assign it to users once it's saved."
            : "Name the role and pick its permissions. You can only grant permissions you have yourself."
        }
      />
      <RoleForm grantable={actor.isSuperAdmin ? "all" : actor.permissions} editable />
    </div>
  );
}
