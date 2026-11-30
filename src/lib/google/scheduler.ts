import { maybeDailyBackup, processQueue, runFullSync } from "@/lib/google/sync";
import { sheetsConfig } from "@/lib/google/config";

const globalForScheduler = globalThis as unknown as { migScheduler?: boolean };

export function startScheduler() {
  // On Vercel there is no long-lived process; Vercel Cron calls /api/cron/* instead.
  if (process.env.VERCEL) return;
  if (globalForScheduler.migScheduler) return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  globalForScheduler.migScheduler = true;

  const hours = Number(process.env.SYNC_INTERVAL_HOURS || "6");
  const intervalMs = (Number.isFinite(hours) && hours > 0 ? hours : 6) * 60 * 60 * 1000;

  setInterval(() => {
    void processQueue().catch((error) => console.error("sync queue", error));
  }, 60_000);

  setInterval(() => {
    if (!sheetsConfig()) return;
    void runFullSync().catch((error) => console.error("scheduled sync", error));
  }, intervalMs);

  setInterval(() => {
    void maybeDailyBackup().catch((error) => console.error("scheduled backup", error));
  }, 60 * 60 * 1000);

  // Catch a missed daily backup shortly after boot.
  setTimeout(() => {
    void maybeDailyBackup().catch((error) => console.error("startup backup", error));
  }, 15_000);
}
