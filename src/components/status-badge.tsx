import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { STATUS_LABELS, type InstalmentStatus } from "@/lib/instalment-status";

type Tone = "success" | "warning" | "danger" | "neutral";

const tones: Record<InstalmentStatus, { variant: Tone; dot: string }> = {
  PAID: { variant: "success", dot: "bg-success" },
  PARTIAL: { variant: "warning", dot: "bg-warning" },
  MISSED: { variant: "danger", dot: "bg-danger" },
  PENDING: { variant: "neutral", dot: "bg-info" },
  WAIVED: { variant: "neutral", dot: "bg-subtle-foreground" },
};

/** Instalment status pill: Paid, Pending, Partially paid, Overdue, Waived/Closed. */
export function StatusBadge({ status, className }: { status: InstalmentStatus; className?: string }) {
  const tone = tones[status];
  return (
    <Badge
      variant={tone.variant}
      dot
      dotClassName={tone.dot}
      data-status={status}
      className={cn(status === "WAIVED" && "text-muted-foreground", className)}
    >
      {STATUS_LABELS[status]}
    </Badge>
  );
}
