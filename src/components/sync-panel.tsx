"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { HardDriveUpload, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { send } from "@/lib/client-api";

export function SyncPanel() {
  const router = useRouter();
  const [pending, setPending] = useState<"sync" | "backup" | null>(null);

  async function run(kind: "sync" | "backup") {
    setPending(kind);
    try {
      const result = await send<{ status: string; message: string }>(
        kind === "sync" ? "/api/sync" : "/api/sync/backup",
        "POST",
      );
      if (result.status === "ok") toast.success(result.message);
      else if (result.status === "disabled" || result.status === "invalid") toast.message(result.message);
      else toast.error(result.message);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Sync failed");
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={pending !== null} onClick={() => run("backup")}>
        <HardDriveUpload aria-hidden data-icon="inline-start" className={pending === "backup" ? "animate-pulse" : undefined} />
        {pending === "backup" ? "Backing up…" : "Backup to Drive now"}
      </Button>
      <Button disabled={pending !== null} onClick={() => run("sync")}>
        <RefreshCw aria-hidden data-icon="inline-start" className={pending === "sync" ? "animate-spin" : undefined} />
        {pending === "sync" ? "Syncing…" : "Sync now"}
      </Button>
    </div>
  );
}
