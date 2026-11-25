import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { SyncPanel } from "@/components/sync-panel";
import { formatTimestamp } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { getSession } from "@/lib/session";
import { getSyncStatus } from "@/lib/google/sync";

export const metadata = { title: "Google sync" };

export default async function SyncPage() {
  const user = await getSession();
  if (!user || !can(user.role, "sync:run")) redirect("/");
  const status = await getSyncStatus();
  return (
    <div>
      <PageHeader
        eyebrow="Mirror"
        title="Google Sheets and Drive"
        description="Every save is queued to the spreadsheet. A daily workbook is copied to Drive. The app keeps working when Google is not configured."
        actions={<SyncPanel />}
      />
      <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
        <section className="rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
          <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">Status</p>
          <p className="mt-2 font-display text-3xl">
            {status.status === "ready" ? "Configured" : status.status === "invalid" ? "Needs attention" : "Disabled"}
          </p>
          {status.reason ? <p className="mt-2 text-sm text-muted-foreground">{status.reason}</p> : null}
          <dl className="mt-4 grid gap-2 text-sm">
            <Row label="Service account" value={status.email || "Not set"} />
            <Row label="Spreadsheet" value={status.sheets ? "Ready" : "Missing spreadsheet id"} />
            <Row label="Drive folder" value={status.drive ? "Ready" : "Missing folder id"} />
            <Row label="Last successful sync" value={status.lastSuccessAt ? formatTimestamp(new Date(status.lastSuccessAt)) : "Never"} />
            <Row label="Last backup" value={status.lastBackupAt ? formatTimestamp(new Date(status.lastBackupAt)) : "Never"} />
            <Row label="Waiting in queue" value={String(status.pendingJobs)} />
            <Row label="Failed jobs" value={String(status.failedJobs)} />
          </dl>
          {status.lastError ? <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{status.lastError}</p> : null}
          {status.lastBackupError ? (
            <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{status.lastBackupError}</p>
          ) : null}
        </section>
        <section className="rounded-2xl bg-card p-5 text-sm ring-1 ring-foreground/10">
          <h2 className="font-display text-2xl">What gets written</h2>
          <ul className="mt-3 space-y-2 text-muted-foreground">
            <li>Consultants — name, phone, email, currency</li>
            <li>Payment Plans — totals and status</li>
            <li>Instalments — due dates, amounts, and derived status</li>
            <li>Payments — receipts already recorded</li>
            <li>Notes — reminder not to add USD and CAD together</li>
          </ul>
          <p className="mt-4 text-muted-foreground">
            Edits made in the sheet are not copied back. If a sync fails, it stays in the queue and retries with backoff. A full resync also runs on a schedule, and you can trigger one here.
          </p>
        </section>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border/70 py-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}
