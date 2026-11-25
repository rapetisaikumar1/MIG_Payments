"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { send } from "@/lib/client-api";

export function VerificationActions({
  instalmentId,
  canConfirm,
  blockedReason,
}: {
  instalmentId: string;
  canConfirm: boolean;
  blockedReason?: string | null;
}) {
  const router = useRouter();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);

  async function decide(decision: "confirm" | "reject") {
    setPending(true);
    try {
      await send(`/api/instalments/${instalmentId}/verification`, "POST", { decision, reason });
      toast.success(decision === "confirm" ? "Payment confirmed" : "Payment rejected");
      setRejecting(false);
      setReason("");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update verification");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={pending || !canConfirm} onClick={() => decide("confirm")}>
          Confirm
        </Button>
        <Button size="sm" variant="outline" disabled={pending} onClick={() => setRejecting((open) => !open)}>
          Reject
        </Button>
      </div>
      {!canConfirm && blockedReason ? <p className="max-w-xs text-xs text-muted-foreground">{blockedReason}</p> : null}
      {rejecting ? (
        <div className="grid gap-2">
          <Textarea
            rows={2}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Why is this receipt rejected?"
          />
          <Button size="sm" variant="destructive" disabled={pending || reason.trim().length < 3} onClick={() => decide("reject")}>
            Reject with this reason
          </Button>
        </div>
      ) : null}
    </div>
  );
}
