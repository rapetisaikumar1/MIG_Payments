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
