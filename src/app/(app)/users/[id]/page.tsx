import Link from "next/link";
import { notFound } from "next/navigation";
import { Info } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { AuditActionBadge, humanizeEntityType } from "@/components/audit-action-badge";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { DataTableShell } from "@/components/data-table-shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/empty-state";
import { PageHeader, SectionHeader } from "@/components/page-header";
import { UserActionBar, UserActionsProvider } from "@/components/users/user-actions";
import { MustChangePasswordBadge, RoleBadge, UserStatusBadge } from "@/components/users/user-badges";
import { formatDateTime, formatRelative } from "@/components/users/format";
import { NotFoundError } from "@/lib/errors";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getSession, loadEarly, requirePagePermission, type SessionUser } from "@/lib/session";
import { getUser, type UserView } from "@/lib/services/users";
import { listAssignableRoles } from "@/lib/services/roles";

const ACTIVITY_LIMIT = 25;

async function loadUser(actor: Promise<SessionUser>, id: string): Promise<UserView> {
  try {
    return await getUser(actor, id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Started alongside the session check; used only once the check has passed.
  const userLoad = loadEarly(prisma.user.findUnique({ where: { id }, select: { name: true } }));
  const actor = await getSession();
  if (!actor || actor.mustChangePassword || !can(actor, "user:view")) return { title: "User" };
  const user = await userLoad;
  return { title: user?.name ?? "User" };
}

export default async function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Everything loads alongside the session check and is used only once it has passed. The
  // role list and the two audit lists are shown only to viewers allowed to see them (checked
  // below), and only for a user that exists (whose id is the one asked for).
  const check = requirePagePermission("user:view");
  const rolesLoad = loadEarly(listAssignableRoles(check));
  const auditLoad = loadEarly(
    Promise.all([
      prisma.auditLog.findMany({ where: { actorId: id }, orderBy: { createdAt: "desc" }, take: ACTIVITY_LIMIT }),
      prisma.auditLog.findMany({
        where: { entityType: "User", entityId: id },
        orderBy: { createdAt: "desc" },
        take: ACTIVITY_LIMIT,
      }),
    ]),
  );
  const user = await loadUser(check, id);
  const actor = await check;
  const canAudit = can(actor, "audit:view");
  const canManage = can(actor, "user:manage");
  const assignableRoles = canManage && user.canManage ? await rolesLoad : [];
  const [activity, changes] = canAudit ? await auditLoad : [[], []];

  const firstName = user.name.split(" ")[0];
  const roleHref = can(actor, "role:view") ? `/roles/${user.role.id}` : undefined;

  return (
    <UserActionsProvider assignableRoles={assignableRoles}>
      <PageHeader
        eyebrow={<Breadcrumbs items={[{ label: "Users", href: "/users" }, { label: user.name }]} />}
        title={
          <>
            <span className="min-w-0 truncate">{user.name}</span>
            {user.isSelf ? <Badge variant="outline">You</Badge> : null}
          </>
        }
        actions={user.canManage ? <UserActionBar user={user} /> : null}
      />

      {!user.active ? (
        <Alert variant="default" className="mb-5">
          <Info />
          <AlertDescription>
            This account is deactivated. {firstName} can&apos;t sign in until it&apos;s reactivated.
          </AlertDescription>
        </Alert>
      ) : user.mustChangePassword ? (
        <Alert variant="warning" className="mb-5">
          <Info />
          <AlertDescription>
            {firstName} must choose a new password the next time they sign in.
          </AlertDescription>
        </Alert>
      ) : null}

      <section aria-labelledby="profile-heading" className="max-w-3xl">
        <SectionHeader
          title={<span id="profile-heading">Profile</span>}
          actions={
            user.isSelf ? (
              <Link href="/account/password" className="text-[13px] font-medium text-primary hover:underline">
                Change your password
              </Link>
            ) : null
          }
        />
        <dl className="divide-y divide-border rounded-lg border border-border bg-card text-[13px]">
          <Detail label="Email">
            <span className="break-all">{user.email}</span>
          </Detail>
          <Detail label="Role">
            <RoleBadge role={user.role} href={roleHref} />
          </Detail>
          <Detail label="Status">
            <UserStatusBadge active={user.active} />
          </Detail>
          <Detail label="Password">
            {user.mustChangePassword ? <MustChangePasswordBadge /> : "No change required"}
          </Detail>
          <Detail label="Last sign-in">
            {user.lastLoginAt ? (
              <time dateTime={user.lastLoginAt} title={formatDateTime(user.lastLoginAt)}>
                {formatRelative(user.lastLoginAt)}
                <span className="text-muted-foreground tabular"> · {formatDateTime(user.lastLoginAt)}</span>
              </time>
            ) : (
              <span className="text-muted-foreground">Never signed in</span>
            )}
          </Detail>
          <Detail label="Created">
            <time dateTime={user.createdAt} className="tabular">
              {formatDateTime(user.createdAt)}
            </time>
            <span className="text-muted-foreground">
              {" "}
              {user.createdBy ? (
                <>
                  by{" "}
                  <Link href={`/users/${user.createdBy.id}`} className="font-medium text-foreground hover:underline">
                    {user.createdBy.name}
                  </Link>
                </>
              ) : (
                "by the system (initial setup)"
              )}
            </span>
          </Detail>
        </dl>
      </section>

      {canAudit ? (
        <>
          <ActivityList
            title="Recent activity"
            entries={activity}
            emptyText={`${user.isSelf ? "You haven't" : `${firstName} hasn't`} done anything that's audited yet.`}
            href={`/audit?actor=${encodeURIComponent(user.email)}`}
            showActor={false}
          />
          <ActivityList
            title="Changes to this account"
            description="Sign-ins, password resets, role and status changes."
            entries={changes}
            emptyText="No changes recorded for this account yet."
            href={`/audit?entity=User&q=${encodeURIComponent(user.email)}`}
            showActor
          />
        </>
      ) : null}
    </UserActionsProvider>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[104px_minmax(0,1fr)] items-center gap-3 px-4 py-2.5 sm:grid-cols-[160px_minmax(0,1fr)] sm:gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-foreground">{children}</dd>
    </div>
  );
}

type AuditEntry = {
  id: string;
  action: string;
  entityType: string;
  summary: string;
  actorName: string | null;
  createdAt: Date;
};

function ActivityList({
  title,
  description,
  entries,
  emptyText,
  href,
  showActor,
}: {
  title: string;
  description?: string;
  entries: AuditEntry[];
  emptyText: string;
  href: string;
  showActor: boolean;
}) {
  return (
    <DataTableShell
      className="mt-8"
      title={
        <>
          {title}
          {entries.length ? (
            <Badge variant="secondary" className="tabular">
              {entries.length === ACTIVITY_LIMIT ? `${ACTIVITY_LIMIT}+` : entries.length}
            </Badge>
          ) : null}
        </>
      }
      description={description}
      actions={
        <Link href={href} className="text-[13px] font-medium text-primary hover:underline">
          Full audit log
        </Link>
      }
      footer={
        entries.length === ACTIVITY_LIMIT ? <span>Showing the latest {ACTIVITY_LIMIT} entries</span> : undefined
      }
    >
      {entries.length === 0 ? (
        <EmptyState bare title="Nothing yet" description={emptyText} className="py-8" />
      ) : (
        <>
          <ol className="divide-y divide-border md:hidden">
            {entries.map((entry) => (
              <li key={entry.id} className="px-4 py-2.5">
                <p className="text-[13px] break-words text-foreground">{entry.summary}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <AuditActionBadge action={entry.action} />
                  <time dateTime={entry.createdAt.toISOString()} title={formatDateTime(entry.createdAt)}>
                    {formatRelative(entry.createdAt)}
                  </time>
                  <span className="text-subtle-foreground">·</span>
                  <span>{showActor ? entry.actorName || "System" : humanizeEntityType(entry.entityType)}</span>
                </div>
              </li>
            ))}
          </ol>
          <Table className="table-fixed max-md:hidden">
            <colgroup>
              <col className="w-36" />
              <col className="w-32" />
              <col />
              <col className="w-44" />
            </colgroup>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Event</TableHead>
                <TableHead>{showActor ? "By" : "Record"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="align-top text-muted-foreground">
                    <time dateTime={entry.createdAt.toISOString()} title={formatDateTime(entry.createdAt)}>
                      {formatRelative(entry.createdAt)}
                    </time>
                  </TableCell>
                  <TableCell className="align-top">
                    <AuditActionBadge action={entry.action} />
                  </TableCell>
                  <TableCell className="align-top break-words whitespace-normal">{entry.summary}</TableCell>
                  <TableCell className="truncate align-top text-muted-foreground">
                    {showActor ? entry.actorName || "System" : humanizeEntityType(entry.entityType)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </DataTableShell>
  );
}



