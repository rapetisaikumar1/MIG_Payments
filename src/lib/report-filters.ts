import type { Currency } from "@prisma/client";
import { currentMonthISO, isDateOnly, monthRange } from "@/lib/dates";
import type { InstalmentStatus } from "@/lib/instalment-status";
import type { ReportFilters } from "@/lib/queries";

export function filtersFromSearch(params: URLSearchParams): ReportFilters {
  const viewParam = params.get("view");
  const view = viewParam === "missed" || viewParam === "all" || viewParam === "closed" ? viewParam : "received";
  const basisParam = params.get("basis");
  const basis =
    basisParam === "due" || basisParam === "received" ? basisParam : view === "received" ? "received" : "due";
  const range = monthRange(currentMonthISO());
  const defaultReceived = view === "received" && !params.has("from") && !params.has("to");
  const fromRaw = params.get("from") ?? (defaultReceived ? range.start : "");
  const toRaw = params.get("to") ?? (defaultReceived ? range.end : "");
  const status = params.get("status") ?? "";
  const currency = params.get("currency") ?? "";
  return {
    view,
    basis,
    from: isDateOnly(fromRaw) ? fromRaw : undefined,
    to: isDateOnly(toRaw) ? toRaw : undefined,
    status: isStatus(status) ? status : "",
    currency: currency === "USD" || currency === "CAD" ? (currency as Currency) : "",
    q: params.get("q") ?? "",
  };
}

function isStatus(value: string): value is InstalmentStatus {
  return value === "PENDING" || value === "PARTIAL" || value === "PAID" || value === "MISSED" || value === "WAIVED";
}

export function filtersToQuery(filters: ReportFilters): string {
  const params = new URLSearchParams();
  params.set("view", filters.view);
  params.set("basis", filters.basis);
  // Always present, even when empty: filtersFromSearch reads a *missing* from/to on the
  // received view as "this month", so dropping them would turn an all-dates link into this month.
  params.set("from", filters.from ?? "");
  params.set("to", filters.to ?? "");
  if (filters.status) params.set("status", filters.status);
  if (filters.currency) params.set("currency", filters.currency);
  if (filters.q) params.set("q", filters.q);
  return params.toString();
}
