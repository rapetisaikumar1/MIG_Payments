import type { VerificationStatus } from "@prisma/client";
import { cn } from "cn";

const styles: Record<VerificationStatus, string> = {
  NONE: "",
  PENDING: "bg-amber-50 text-amber-950 ring-amber-300",
  CONFIRMED: "bg-teal-50 text-teal-950 ring-teal-300",
  REJECTED: "bg-rose-50 text-rose-950 ring-rose-300",
};

const labels: Record<VerificationStatus, string> = {
  NONE: "",
  PENDING: "Pending verification",
  CONFIRMED: "Confirmed",
  REJECTED: "Rejected",
};

export function VerificationBadge({
  status,
  verifier,
  verifiedAt,
  reason,
}: {
  status: VerificationStatus;
  verifier?: string | null;
  verifiedAt?: string | null;
  reason?: string | null;
}) {
  if (status === "NONE") return null;
  const when = verifiedAt
    ? new Date(verifiedAt).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : null;
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", styles[status])}>
        {labels[status]}
      </span>
      {verifier && when ? (
        <span className="text-[11px] text-muted-foreground">
          {verifier} · {when}
        </span>
      ) : null}
      {status === "REJECTED" && reason ? <span className="max-w-48 text-[11px] text-rose-800">{reason}</span> : null}
    </span>
  );
}
