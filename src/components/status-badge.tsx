import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { STATUS_LABELS, type InstalmentStatus } from "@/lib/instalment-status";

type Variant = "success" | "warning" | "danger" | "neutral" | "outline";

// Paid = green, Partially paid = amber, Overdue = red, Pending = gray fill,
// Waived/Closed = quiet outline (resolved, nothing to do).
const variants: Record<InstalmentStatus, Variant> = {
  PAID: "success",
  PARTIAL: "warning",
  MISSED: "danger",
  PENDING: "neutral",
  WAIVED: "outline",
};

/** Instalment status badge: Paid, Pending, Partially paid, Overdue, Waived/Closed. */
export function StatusBadge({ status, className }: { status: InstalmentStatus; className?: string }) {
  return (
    <Badge variant={variants[status]} data-status={status} className={cn(className)}>
      {STATUS_LABELS[status]}
    </Badge>
  );
}
