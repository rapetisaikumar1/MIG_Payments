import { cn } from "cn";
import { STATUS_LABELS, type InstalmentStatus } from "@/lib/instalment-status";

const styles: Record<InstalmentStatus, string> = {
  PAID: "bg-emerald-100 text-emerald-900 ring-emerald-300/80",
  PARTIAL: "bg-amber-100 text-amber-950 ring-amber-300/80",
  MISSED: "bg-rose-100 text-rose-900 ring-rose-300/80",
  PENDING: "bg-stone-100 text-stone-700 ring-stone-300/80",
  WAIVED: "bg-slate-200 text-slate-800 ring-slate-300",
};

export function StatusBadge({ status }: { status: InstalmentStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
        styles[status],
      )}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}
