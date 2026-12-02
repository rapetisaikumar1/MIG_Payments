"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { send } from "@/lib/client-api";

export function ArchiveConsultant({
  id,
  name,
  archived,
  className,
}: {
  id: string;
  name: string;
  archived: boolean;
  className?: string;
}) {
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
    <Button variant={archived ? "outline" : "ghost"} disabled={pending} onClick={toggle} className={cn(!archived && "text-muted-foreground hover:text-foreground", className)}>
      {archived ? "Restore profile" : "Archive profile"}
    </Button>
  );
}
