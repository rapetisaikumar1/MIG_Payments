import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { InviteUser, UserRowActions } from "@/components/user-admin";
import { prisma } from "@/lib/prisma";
import { ROLE_LABELS, can } from "@/lib/permissions";
import { formatTimestamp } from "@/lib/dates";
import { getSession } from "@/lib/session";

export const metadata = { title: "Team" };

export default async function UsersPage() {
  const actor = await getSession();
  if (!actor || !can(actor.role, "user:manage")) redirect("/");
  const users = await prisma.user.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] });
  return (
    <div>
      <PageHeader
        eyebrow="Access"
        title="Team"
        description="Invite accounts staff. People cannot register themselves."
      />
      <InviteUser />
      <div className="mt-6 overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10">
        <table className="w-full text-sm">
          <thead className="bg-muted/70 text-left text-xs tracking-wide text-muted-foreground uppercase">
            <tr>
              <th className="px-4 py-3 font-medium">Person</th>
              <th className="px-3 py-3 font-medium">Role</th>
              <th className="px-3 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Added</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.id} className="border-t border-border">
                <td className="px-4 py-3">
                  <p className="font-medium">{user.name}</p>
                  <p className="text-xs text-muted-foreground">{user.email}</p>
                </td>
                <td className="px-3 py-3">
                  <UserRowActions user={user} isSelf={user.id === actor.id} />
                  <p className="mt-1 text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</p>
                </td>
                <td className="px-3 py-3">{user.active ? "Active" : "Inactive"}</td>
                <td className="px-4 py-3 text-muted-foreground">{formatTimestamp(user.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
