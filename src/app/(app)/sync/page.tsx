import { CircleX, Clock, FileSpreadsheet, HardDrive, Info, RefreshCw, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { StatCard, StatGrid } from "@/components/stat-card";
import { SyncPanel } from "@/components/sync-panel";
import { formatTimestamp } from "@/lib/dates";
import { requirePagePermission } from "@/lib/session";
import { getSyncStatus } from "@/lib/google/sync";
import { cn } from "cn";

export const metadata = { title: "Google sync" };

export default async function SyncPage() {
  await requirePagePermission("sync:run");
  const status = await getSyncStatus();
  const statusLabel = status.status === "ready" ? "Configured" : status.status === "invalid" ? "Needs attention" : "Disabled";
  const statusVariant = status.status === "ready" ? "success" : status.status === "invalid" ? "warning" : "neutral";
  return (
    <div>
      <PageHeader
        eyebrow="Mirror"
        title="Google Sheets and Drive"
        description="Every save is queued to the spreadsheet. A daily workbook is copied to Drive. The app keeps working when Google is not configured."
        actions={<SyncPanel />}
      />
      {status.lastError || status.lastBackupError ? (
        <div className="mb-6 grid gap-3">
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
      <StatGrid className="grid-cols-2">
        <StatCard
          label="Last successful sync"
          value={<span className="text-lg">{status.lastSuccessAt ? formatTimestamp(new Date(status.lastSuccessAt)) : "Never"}</span>}
          icon={RefreshCw}
          tone={status.lastSuccessAt ? "success" : "default"}
        />
        <StatCard
          label="Last backup"
          value={<span className="text-lg">{status.lastBackupAt ? formatTimestamp(new Date(status.lastBackupAt)) : "Never"}</span>}
          icon={HardDrive}
          tone={status.lastBackupAt ? "success" : "default"}
        />
        <StatCard label="Waiting in queue" value={String(status.pendingJobs)} icon={Clock} tone="info" />
        <StatCard
          label="Failed jobs"
          value={String(status.failedJobs)}
          icon={TriangleAlert}
          tone={status.failedJobs ? "danger" : "default"}
          hint={status.failedJobs ? "Retried with backoff" : undefined}
        />
      </StatGrid>
      <div className="mt-6 grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
        <Card>
          <CardHeader className="border-b">
            <CardTitle>Status</CardTitle>
            <CardDescription>Google service account and destinations.</CardDescription>
            <CardAction>
              <Badge variant={statusVariant} dot>
                {statusLabel}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent>
            {status.reason ? (
              <Alert variant={status.status === "invalid" ? "warning" : "default"} className="mb-4">
                <Info />
                <AlertDescription className="text-foreground">{status.reason}</AlertDescription>
              </Alert>
            ) : null}
            <dl className="divide-y divide-border text-sm">
              <Row label="Service account" value={status.email || "Not set"} muted={!status.email} />
              <Row
                label="Spreadsheet"
                value={
                  <Badge variant={status.sheets ? "success" : "neutral"} dot>
                    {status.sheets ? "Ready" : "Missing spreadsheet id"}
                  </Badge>
                }
              />
              <Row
                label="Drive folder"
                value={
                  <Badge variant={status.drive ? "success" : "neutral"} dot>
                    {status.drive ? "Ready" : "Missing folder id"}
                  </Badge>
                }
              />
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="border-b">
            <CardTitle>What gets written</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <ul className="grid gap-2.5 text-[13px]">
              {WRITTEN.map(([name, detail]) => (
                <li key={name} className="flex items-start gap-2.5">
                  <FileSpreadsheet aria-hidden className="mt-0.5 size-4 shrink-0 text-subtle-foreground" />
                  <span>
                    <span className="font-medium text-foreground">{name}</span>
                    <span className="text-muted-foreground"> — {detail}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="border-t border-border pt-4 text-[13px] leading-relaxed text-muted-foreground">
              Edits made in the sheet are not copied back. If a sync fails, it stays in the queue and retries with backoff. A full resync also runs on a schedule, and you can trigger one here.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

const WRITTEN = [
  ["Consultants", "name, phone, email, currency"],
  ["Payment Plans", "totals and status"],
  ["Instalments", "due dates, amounts, and derived status"],
  ["Payments", "receipts already recorded"],
  ["Notes", "reminder not to add USD and CAD together"],
] as const;

function Row({ label, value, muted = false }: { label: string; value: React.ReactNode; muted?: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("min-w-0 text-right break-all", muted && "text-muted-foreground")}>{value}</dd>
    </div>
  );
}
