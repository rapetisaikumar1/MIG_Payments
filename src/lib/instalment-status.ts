export const INSTALMENT_STATUSES = ["PENDING", "PARTIAL", "PAID", "MISSED", "WAIVED"] as const;

export type InstalmentStatus = (typeof INSTALMENT_STATUSES)[number];

export const STATUS_LABELS: Record<InstalmentStatus, string> = {
  PENDING: "Pending",
  PARTIAL: "Partially paid",
  PAID: "Paid",
  MISSED: "Overdue",
  WAIVED: "Waived/Closed",
};

/**
 * An instalment past its due date with less than the full amount received
 * is missed (overdue), even when a partial amount has been recorded.
 * Due today is not yet past due.
 * A fully paid instalment stays paid even if the money arrived after the due date.
 */
export function deriveInstalmentStatus(input: {
  dueDate: string;
  amountDueCents: number;
  amountReceivedCents: number;
  today: string;
  waived?: boolean;
}): InstalmentStatus {
  const { dueDate, amountDueCents, amountReceivedCents, today, waived } = input;
  if (amountDueCents <= 0 || amountReceivedCents >= amountDueCents) {
    return "PAID";
  }
  if (waived) return "WAIVED";
  if (dueDate < today) {
    return "MISSED";
  }
  if (amountReceivedCents > 0) {
    return "PARTIAL";
  }
  return "PENDING";
}
