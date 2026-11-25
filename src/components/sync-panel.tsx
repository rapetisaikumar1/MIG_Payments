"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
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
      <Button className="h-10" disabled={pending !== null} onClick={() => run("sync")}>
        {pending === "sync" ? "Syncing…" : "Sync now"}
      </Button>
      <Button variant="outline" className="h-10" disabled={pending !== null} onClick={() => run("backup")}>
        {pending === "backup" ? "Backing up…" : "Backup to Drive now"}
      </Button>
    </div>
  );
}
