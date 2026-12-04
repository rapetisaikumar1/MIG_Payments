import { Badge } from "@/components/ui/badge";

type ActionVariant = "success" | "danger" | "warning" | "neutral" | "outline";

/**
 * One colour mapping for audit actions, used by /audit and the user detail activity lists.
 * Colour only marks actions that matter when scanning a log:
 *   success  something was created / confirmed / brought back
 *   danger   something was removed, rejected or switched off
 *   warning  something was closed, archived or had its password reset
 *   neutral  ordinary edits (update, attach, sync, backup, password change, …)
 *   outline  routine sessions (sign-in / sign-out) — quietest
 */
export function auditActionVariant(action: string): ActionVariant {
  switch (action) {
    case "CREATE":
    case "CONFIRM":
    case "ACTIVATE":
    case "REOPEN":
    case "RESTORE":
      return "success";
    case "DELETE":
    case "REJECT":
    case "DEACTIVATE":
      return "danger";
    case "CLOSE":
    case "ARCHIVE":
    case "PASSWORD_RESET":
      return "warning";
    case "LOGIN":
    case "LOGOUT":
      return "outline";
    default:
      return "neutral";
  }
}

/** "DEACTIVATE" -> "Deactivate", "PASSWORD_RESET" -> "Password reset". */
export function humanizeAuditAction(value: string) {
  const words = value.replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Model names that read differently in the UI ("PaymentMethod" records are accounts). */
const ENTITY_LABELS: Record<string, string> = {
  PaymentMethod: "Account",
  PaymentCurrency: "Currency",
};

/** "PaymentPlan" -> "Payment plan"; "PaymentMethod" -> "Account". */
export function humanizeEntityType(value: string) {
  return ENTITY_LABELS[value] ?? humanizeAuditAction(value.replace(/([a-z])([A-Z])/g, "$1 $2"));
}

export function AuditActionBadge({ action, className }: { action: string; className?: string }) {
  return (
    <Badge variant={auditActionVariant(action)} className={className}>
      {humanizeAuditAction(action)}
    </Badge>
  );
}
