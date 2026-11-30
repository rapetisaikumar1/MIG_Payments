import Link from "next/link";
import { notFound } from "next/navigation";
import { History, Info } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { DataTableShell } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { UserActionBar, UserActionsProvider } from "@/components/users/user-actions";
import { MustChangePasswordBadge, RoleBadge, UserStatusBadge } from "@/components/users/user-badges";
import { formatDateTime, formatRelative, initialsFor } from "@/components/users/format";
import { NotFoundError } from "@/lib/errors";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getSession, requirePagePermission, type SessionUser } from "@/lib/session";
import { getUser, type UserView } from "@/lib/services/users";
import { listAssignableRoles } from "@/lib/services/roles";
import { cn } from "cn";

const ACTIVITY_LIMIT = 25;

async function loadUser(actor: SessionUser, id: string): Promise<UserView> {
  try {
    return await getUser(actor, id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const actor = await getSession();
  if (!actor || actor.mustChangePassword || !can(actor, "user:view")) return { title: "User" };
  const { id } = await params;
  const user = await prisma.user.findUnique({ where: { id }, select: { name: true } });
  return { title: user?.name ?? "User" };
}

export default async function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission("user:view");
  const { id } = await params;
  const user = await loadUser(actor, id);
  const canAudit = can(actor, "audit:view");
  const canManage = can(actor, "user:manage");

  const [assignableRoles, activity, changes] = await Promise.all([
    canManage && user.canManage ? listAssignableRoles(actor) : Promise.resolve([]),
    canAudit
      ? prisma.auditLog.findMany({ where: { actorId: user.id }, orderBy: { createdAt: "desc" }, take: ACTIVITY_LIMIT })
      : Promise.resolve([]),
    canAudit
      ? prisma.auditLog.findMany({
          where: { entityType: "User", entityId: user.id },
          orderBy: { createdAt: "desc" },
          take: ACTIVITY_LIMIT,
        })
      : Promise.resolve([]),
  ]);

  const firstName = user.name.split(" ")[0];
  const roleHref = can(actor, "role:view") ? `/roles/${user.role.id}` : undefined;

  return (
    <UserActionsProvider assignableRoles={assignableRoles}>
      <PageHeader
        eyebrow={<Breadcrumbs items={[{ label: "Users", href: "/users" }, { label: user.name }]} />}
        title={
          <span className="flex min-w-0 items-center gap-3">
            <Avatar size="lg" className={cn(!user.active && "bg-muted text-muted-foreground")}>
              <AvatarFallback>{initialsFor(user.name)}</AvatarFallback>
            </Avatar>
            <span className="min-w-0 truncate">{user.name}</span>
            {user.isSelf ? <Badge variant="outline">You</Badge> : null}
          </span>
        }
        actions={
          user.canManage ? (
            <div className="flex flex-wrap gap-2">
              <UserActionBar user={user} />
            </div>
          ) : null
        }
      />

      {!user.active ? (
        <Alert variant="default" className="mb-6">
          <Info />
          <AlertDescription>
            This account is deactivated. {firstName} can&apos;t sign in until it&apos;s reactivated.
          </AlertDescription>
        </Alert>
      ) : user.mustChangePassword ? (
        <Alert variant="warning" className="mb-6">
          <Info />
          <AlertDescription>
            {firstName} must choose a new password the next time they sign in.
          </AlertDescription>
        </Alert>
      ) : null}

      <section className="rounded-lg border border-border bg-card shadow-xs" aria-labelledby="profile-heading">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 id="profile-heading" className="text-[15px] font-semibold tracking-[-0.01em]">
            Profile
          </h2>
          {user.isSelf ? (
            <Link href="/account/password" className="text-sm font-medium text-primary hover:underline">
              Change your password
            </Link>
          ) : null}
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 px-4 py-4 lg:grid-cols-3 lg:gap-x-8">
          <Detail label="Email" className="max-sm:col-span-2">
            <span className="break-all">{user.email}</span>
          </Detail>
          <Detail label="Role">
            <RoleBadge role={user.role} href={roleHref} />
          </Detail>
          <Detail label="Status">
            <span className="flex flex-wrap items-center gap-1.5">
              <UserStatusBadge active={user.active} />
            </span>
          </Detail>
          <Detail label="Password">
            {user.mustChangePassword ? (
              <MustChangePasswordBadge />
            ) : (
              <span className="text-foreground">No change required</span>
            )}
          </Detail>
          <Detail label="Last sign-in">
            {user.lastLoginAt ? (
              <time dateTime={user.lastLoginAt} title={formatDateTime(user.lastLoginAt)}>
                {formatRelative(user.lastLoginAt)}
                <span className="text-muted-foreground"> · {formatDateTime(user.lastLoginAt)}</span>
              </time>
            ) : (
              <span className="text-muted-foreground">Never signed in</span>
            )}
          </Detail>
          <Detail label="Created">
            <time dateTime={user.createdAt}>{formatDateTime(user.createdAt)}</time>
            <span className="block text-xs text-muted-foreground">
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
        <div className="mt-8 grid gap-6 xl:grid-cols-2">
          <ActivityList
            title="Recent activity"
            description={`What ${user.isSelf ? "you" : firstName} did most recently.`}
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
        </div>
      ) : null}
    </UserActionsProvider>
  );
}

function Detail({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm">{children}</dd>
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
  description: string;
  entries: AuditEntry[];
  emptyText: string;
  href: string;
  showActor: boolean;
}) {
  return (
    <DataTableShell
      title={title}
      description={description}
      actions={
        <Link href={href} className="text-sm font-medium text-primary hover:underline">
          Full audit log
        </Link>
      }
      footer={
        entries.length === ACTIVITY_LIMIT ? <span>Showing the latest {ACTIVITY_LIMIT} entries</span> : undefined
      }
    >
      {entries.length === 0 ? (
        <EmptyState bare icon={History} title="Nothing yet" description={emptyText} className="py-10" />
      ) : (
        <ol className="divide-y divide-border">
          {entries.map((entry) => (
            <li key={entry.id} className="px-4 py-2.5">
              <div className="min-w-0">
                <p className="text-[13px] leading-relaxed break-words text-foreground">{entry.summary}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <Badge variant={actionVariant(entry.action)}>{humanize(entry.action)}</Badge>
                  <span>
                    <time dateTime={entry.createdAt.toISOString()} title={formatDateTime(entry.createdAt)}>
                      {formatRelative(entry.createdAt)}
                    </time>
                    {showActor ? <> · {entry.actorName || "System"}</> : <> · {splitWords(entry.entityType)}</>}
                  </span>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </DataTableShell>
  );
}

type BadgeVariant = "success" | "danger" | "info" | "warning" | "violet" | "neutral" | "primary" | "secondary";

function actionVariant(action: string): BadgeVariant {
  switch (action) {
    case "CREATE":
    case "CONFIRM":
    case "ACTIVATE":
      return "success";
    case "DELETE":
    case "REJECT":
    case "DEACTIVATE":
      return "danger";
    case "UPDATE":
    case "ATTACH":
      return "info";
    case "CLOSE":
    case "ARCHIVE":
    case "PASSWORD_RESET":
      return "warning";
    case "REOPEN":
    case "RESTORE":
    case "PASSWORD_CHANGE":
      return "primary";
    case "SYNC":
    case "BACKUP":
      return "violet";
    case "LOGIN":
    case "LOGOUT":
      return "neutral";
    default:
      return "secondary";
  }
}

function humanize(value: string) {
  const words = value.replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function splitWords(value: string) {
  return humanize(value.replace(/([a-z])([A-Z])/g, "$1 $2"));
}
