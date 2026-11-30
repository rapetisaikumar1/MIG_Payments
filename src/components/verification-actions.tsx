"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Lock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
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
        <Button variant="success" disabled={pending || !canConfirm} onClick={() => decide("confirm")}>
          <Check aria-hidden data-icon="inline-start" />
          {pending && !rejecting ? "Confirming…" : "Confirm"}
        </Button>
        <Button
          variant="destructive-outline"
          disabled={pending}
          aria-expanded={rejecting}
          onClick={() => setRejecting((open) => !open)}
        >
          <X aria-hidden data-icon="inline-start" />
          Reject
        </Button>
      </div>
      {!canConfirm && blockedReason ? (
        <p className="flex max-w-xs items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
          <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {blockedReason}
        </p>
      ) : null}
      {rejecting ? (
        <div className="grid gap-2 rounded-md border border-danger/20 bg-danger-soft/60 p-3">
          <Label htmlFor={`reject-reason-${instalmentId}`} className="text-xs">
            Reason for rejecting
          </Label>
          <Textarea
            id={`reject-reason-${instalmentId}`}
            rows={2}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Why is this receipt rejected?"
            className="bg-card"
          />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="destructive" disabled={pending || reason.trim().length < 3} onClick={() => decide("reject")}>
              {pending && rejecting ? "Rejecting…" : "Reject with this reason"}
            </Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setRejecting(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
