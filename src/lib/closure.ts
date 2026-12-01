import type { ClosureReason, PlanStatus } from "@prisma/client";

export const CLOSURE_REASON_LABELS: Record<ClosureReason, string> = {
  JOB_LOSS: "Job loss",
  SETTLEMENT: "Settlement/negotiated",
  WRITE_OFF: "Write-off",
  OTHER: "Other",
};

export const CLOSURE_REASONS = (Object.keys(CLOSURE_REASON_LABELS) as ClosureReason[]).map((value) => ({
  value,
  label: CLOSURE_REASON_LABELS[value],
}));

export function planStatusLabel(status: PlanStatus): string {
  switch (status) {
    case "ACTIVE":
      return "Active";
    case "COMPLETED":
      return "Completed";
    case "CANCELLED":
      return "Cancelled";
    case "CLOSED_EARLY":
      return "Closed early";
  }
}

/**
 * What closing a plan early writes off: the unpaid part of each instalment. An overpaid
 * instalment does not reduce what is still owed on the others.
 */
export function writeOffCents(instalments: { amountDueCents: number; amountReceivedCents: number }[]): number {
  return instalments.reduce((sum, row) => sum + Math.max(0, row.amountDueCents - row.amountReceivedCents), 0);
}
