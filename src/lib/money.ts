import type { Currency } from "@prisma/client";
import { ValidationError } from "@/lib/errors";

export function formatMoney(cents: number, currency: Currency): string {
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    currencyDisplay: "code",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
  return formatted;
}

export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function dollarsToCents(value: string): number {
  const cleaned = value.replace(/[$,\s]/g, "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new ValidationError("Enter an amount with up to two decimal places");
  }
  const [dollars, fraction = ""] = cleaned.split(".");
  const cents = Number(dollars) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) {
    throw new ValidationError("That amount is too large");
  }
  return cents;
}

export function outstandingCents(dueCents: number, receivedCents: number): number {
  return Math.max(0, dueCents - receivedCents);
}
