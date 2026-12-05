import { CircleX } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { PageHeader, SectionHeader } from "@/components/page-header";
import { StatCard, StatGrid } from "@/components/stat-card";
import { SyncPanel } from "@/components/sync-panel";
import { formatTimestamp } from "@/lib/dates";
import { loadEarly, requirePagePermission } from "@/lib/session";
import { getSyncStatus } from "@/lib/google/sync";
import { cn } from "cn";

export const metadata = { title: "Google sync" };

export default async function SyncPage() {
  // Loaded alongside the session check; used only once the check has passed.
  const statusLoad = loadEarly(getSyncStatus());
  await requirePagePermission("sync:run");
  const status = await statusLoad;
  const statusLabel = status.status === "ready" ? "Configured" : status.status === "invalid" ? "Needs attention" : "Disabled";
  const statusVariant = status.status === "ready" ? "success" : status.status === "invalid" ? "warning" : "neutral";
  return (
    <div>
      <PageHeader
        title="Google Sheets and Drive"
        description="Every save is queued to the spreadsheet. A daily workbook is copied to Drive. The app keeps working when Google is not configured."
        actions={<SyncPanel />}
      />
      {status.lastError || status.lastBackupError ? (
        <div className="mb-5 grid gap-2">
          {status.lastError ? (
            <Alert variant="danger">
              <CircleX />
              <AlertTitle>Last sync failed</AlertTitle>
              <AlertDescription className="break-words">{status.lastError}</AlertDescription>
            </Alert>
          ) : null}
          {status.lastBackupError ? (
            <Alert variant="danger">
              <CircleX />
              <AlertTitle>Last backup failed</AlertTitle>
              <AlertDescription className="break-words">{status.lastBackupError}</AlertDescription>
            </Alert>
          ) : null}
        </div>
      ) : null}
      <StatGrid>
        <StatCard
          label="Last successful sync"
          value={<span className="max-sm:text-base">{status.lastSuccessAt ? formatTimestamp(new Date(status.lastSuccessAt)) : "Never"}</span>}
        />
        <StatCard
          label="Last backup"
          value={<span className="max-sm:text-base">{status.lastBackupAt ? formatTimestamp(new Date(status.lastBackupAt)) : "Never"}</span>}
        />
        <StatCard label="Waiting in queue" value={String(status.pendingJobs)} />
        <StatCard
          label="Failed jobs"
          value={String(status.failedJobs)}
          tone={status.failedJobs ? "danger" : "default"}
          hint={status.failedJobs ? "Retried with backoff" : undefined}
        />
      </StatGrid>
      <div className="mt-8 grid gap-8 lg:grid-cols-2 lg:gap-6">
        <section className="min-w-0">
          <SectionHeader
            title={
              <>
                Status
                <Badge variant={statusVariant}>{statusLabel}</Badge>
              </>
            }
          />
          <dl className="divide-y divide-border rounded-lg border border-border bg-card text-[13px]">
            <Row label="Service account" value={status.email || "Not set"} muted={!status.email} />
            <Row
              label="Spreadsheet"
              value={<Badge variant={status.sheets ? "success" : "neutral"}>{status.sheets ? "Ready" : "Missing spreadsheet id"}</Badge>}
            />
            <Row
              label="Drive folder"
              value={<Badge variant={status.drive ? "success" : "neutral"}>{status.drive ? "Ready" : "Missing folder id"}</Badge>}
            />
          </dl>
          {status.reason ? (
            <p className={cn("mt-2.5 text-[13px] leading-5", status.status === "invalid" ? "text-warning" : "text-muted-foreground")}>
              {status.reason}
            </p>
          ) : null}
        </section>
        <section className="min-w-0">
          <SectionHeader title="What gets written" />
          <dl className="divide-y divide-border rounded-lg border border-border bg-card text-[13px]">
            {/* Name over detail: the details are sentences, which wrap badly right-aligned. */}
            {WRITTEN.map(([name, detail]) => (
              <div key={name} className="grid gap-0.5 px-4 py-2.5">
                <dt className="font-medium text-foreground">{name}</dt>
                <dd className="text-muted-foreground">{detail}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2.5 text-[13px] leading-5 text-muted-foreground">
            Edits made in the sheet are not copied back. If a sync fails, it stays in the queue and retries with backoff. A full resync also runs on a schedule, and you can trigger one here.
          </p>
        </section>
      </div>
    </div>
  );
}

const WRITTEN = [
  ["Consultants", "name and currency (phone and email only for older profiles)"],
  ["Payment Plans", "totals and status"],
  ["Instalments", "due dates, amounts, and derived status"],
  ["Payments", "receipts already recorded"],
  ["Notes", "reminder not to add different currencies together"],
] as const;

function Row({ label, value, muted = false }: { label: React.ReactNode; value: React.ReactNode; muted?: boolean }) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-4 px-4 py-2.5">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className={cn("min-w-0 text-right [overflow-wrap:anywhere]", muted && "text-muted-foreground")}>{value}</dd>
    </div>
  );
}
