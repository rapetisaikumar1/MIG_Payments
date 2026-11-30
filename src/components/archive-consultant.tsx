"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, ArchiveRestore } from "lucide-react";
import { Button } from "@/components/ui/button";
import { send } from "@/lib/client-api";

export function ArchiveConsultant({ id, name, archived }: { id: string; name: string; archived: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function toggle() {
    const verb = archived ? "Restore" : "Archive";
    if (!window.confirm(`${verb} ${name}? Payment history stays in the ledger.`)) return;
    setPending(true);
    try {
      await send(`/api/consultants/${id}`, "PATCH", { archived: !archived });
      toast.success(archived ? "Consultant restored" : "Consultant archived");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update");
    } finally {
      setPending(false);
    }
  }

  return (
    <Button variant={archived ? "outline" : "ghost"} disabled={pending} onClick={toggle} className={archived ? undefined : "text-muted-foreground hover:text-foreground"}>
      {archived ? <ArchiveRestore /> : <Archive />}
      {archived ? "Restore profile" : "Archive profile"}
    </Button>
  );
}
