import type { VerificationStatus } from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { formatTimestamp } from "@/lib/dates";

const variants: Record<Exclude<VerificationStatus, "NONE">, "violet" | "success" | "danger"> = {
  PENDING: "violet",
  CONFIRMED: "success",
  REJECTED: "danger",
};

export const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  NONE: "",
  PENDING: "Awaiting verification",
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
  // Format in the app time zone (like the audit log), not the server's or browser's
  // local zone: this badge also renders inside client components, where a local-zone
  // string differs between the server render and hydration.
  const when = verifiedAt ? formatTimestamp(new Date(verifiedAt)) : null;
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <Badge variant={variants[status]} data-verification={status}>
        {VERIFICATION_LABELS[status]}
      </Badge>
      {verifier && when ? (
        <span className="max-w-56 text-xs leading-4 whitespace-normal text-muted-foreground">
          {verifier} · {when}
        </span>
      ) : null}
      {status === "REJECTED" && reason ? (
        <span className="max-w-56 text-xs leading-4 whitespace-normal text-danger">{reason}</span>
      ) : null}
    </span>
  );
}
