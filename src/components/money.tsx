import { cn } from "cn";
import { formatMoney } from "@/lib/money";

export function Money({
  cents,
  currency,
  className,
}: {
  cents: number;
  currency: string;
  className?: string;
}) {
  return <span className={cn("tabular whitespace-nowrap", className)}>{formatMoney(cents, currency)}</span>;
}
