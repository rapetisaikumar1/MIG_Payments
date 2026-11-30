"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Lock } from "lucide-react";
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

  // `contents`: the buttons, the blocked note and the reject form become items of the
  // queue row's grid. Buttons sit in the actions column; the note and form span the row.
  return (
    <div className="contents">
      <div className="flex justify-end gap-2">
        <Button
          size="sm"
          disabled={pending || !canConfirm}
          onClick={() => decide("confirm")}
          title={!canConfirm && blockedReason ? blockedReason : undefined}
        >
          {pending && !rejecting ? "Confirming…" : "Confirm"}
        </Button>
        <Button
          size="sm"
          variant="destructive-outline"
          disabled={pending}
          aria-expanded={rejecting}
          onClick={() => setRejecting((open) => !open)}
        >
          Reject
        </Button>
      </div>
      {!canConfirm && blockedReason ? (
        <p className="col-span-full flex items-start gap-1.5 text-xs text-muted-foreground @min-[62rem]:justify-end">
          <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {blockedReason}
        </p>
      ) : null}
      {rejecting ? (
        <div className="col-span-full grid gap-2 rounded-md border border-border bg-muted/60 p-3 @min-[62rem]:ml-auto @min-[62rem]:w-full @min-[62rem]:max-w-md">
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
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setRejecting(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="destructive" disabled={pending || reason.trim().length < 3} onClick={() => decide("reject")}>
              {pending && rejecting ? "Rejecting…" : "Reject with this reason"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
