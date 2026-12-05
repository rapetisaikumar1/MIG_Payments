import type { ReportFilters, runReport } from "@/lib/queries";
import { Money } from "@/components/money";
import { StatCard, StatGrid } from "@/components/stat-card";

export type ReportTotals = Awaited<ReturnType<typeof runReport>>["totals"];
type Bucket = ReportTotals[string];
type MoneyKey = Exclude<keyof Bucket, "count">;

/**
 * The report's summary strip: four cells chosen by view. Money cells list each shown
 * currency on its own line (different currencies are never added); counts are summed.
 * Returns null when no shown currency has rows, so the page can render its empty state.
 */
export function ReportSummary({
  view,
  totals,
  currency,
  className,
}: {
  view: ReportFilters["view"];
  totals: ReportTotals;
  currency: string;
  className?: string;
}): React.JSX.Element | null {
  // Totals arrive ordered (USD, CAD, then the rest alphabetically); keep that order.
  const codes = Object.keys(totals);
  const shown = currency
    ? codes.filter((code) => code === currency)
    : codes.filter((code) => totals[code].count > 0);
  if (!shown.some((code) => totals[code].count > 0)) return null;

  const count = shown.reduce((sum, code) => sum + totals[code].count, 0);
  const has = (key: MoneyKey) => shown.some((code) => totals[code][key] > 0);
  const money = (key: MoneyKey) =>
    shown.map((code) => (
      <Money
        key={code}
        cents={totals[code][key]}
        currency={code}
        className="block"
      />
    ));

  const cards: {
    label: string;
    value: React.ReactNode;
    hint?: string;
    danger?: boolean;
  }[] =
    view === "received"
      ? [
          { label: "Received", value: money("receivedCents") },
          { label: "Confirmed", value: money("confirmedCents") },
          {
            label: "Awaiting verification",
            value: money("unverifiedCents"),
            hint: "Pending or rejected",
          },
          { label: "Payments", value: count },
        ]
      : view === "missed"
        ? [
            { label: "Overdue instalments", value: count, danger: count > 0 },
            {
              label: "Outstanding",
              value: money("outstandingCents"),
              danger: has("outstandingCents"),
            },
            { label: "Amount due", value: money("dueCents") },
            { label: "Received so far", value: money("receivedCents") },
          ]
        : view === "closed"
          ? [
              { label: "Instalments", value: count },
              { label: "Received", value: money("receivedCents") },
              { label: "Written off", value: money("writtenOffCents") },
              { label: "Outstanding", value: money("outstandingCents") },
            ]
          : [
              { label: "Instalments", value: count },
              { label: "Amount due", value: money("dueCents") },
              { label: "Received", value: money("receivedCents") },
              { label: "Outstanding", value: money("outstandingCents") },
            ];

  return (
    <StatGrid className={className} size={shown.length > 1 ? "sm" : "default"}>
      {cards.map((card) => (
        <StatCard
          key={card.label}
          label={card.label}
          value={card.value}
          hint={card.hint}
          tone={card.danger ? "danger" : "default"}
        />
      ))}
    </StatGrid>
  );
}
