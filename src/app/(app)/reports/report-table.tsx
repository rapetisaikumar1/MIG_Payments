import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/empty-state";
import { Money } from "@/components/money";
import { StatusBadge } from "@/components/status-badge";
import { VerificationBadge } from "@/components/verification-badge";
import { formatDisplayDate, parseDateOnly, todayISO } from "@/lib/dates";
import type { ReportFilters, ReportRow } from "@/lib/queries";

type View = ReportFilters["view"];
type Basis = ReportFilters["basis"];

const DAY_MS = 86_400_000;

/** The missed view ignores the date basis: it is always about the due date. */
function usesReceivedDate(view: View, basis: Basis) {
  return view === "received" || (view !== "missed" && basis === "received");
}

/** Received views carry the verification state; missed/closed views leave it out. */
function showsVerification(view: View) {
  return view === "received" || view === "all";
}

function daysOverdue(dueDate: string, today: string) {
  return Math.max(0, Math.round((parseDateOnly(today).getTime() - parseDateOnly(dueDate).getTime()) / DAY_MS));
}

function dayCount(days: number) {
  return `${days} day${days === 1 ? "" : "s"}`;
}

function planLine(row: ReportRow) {
  return `${row.planLabel} · #${row.sequence}`;
}

function Verification({ row }: { row: ReportRow }) {
  return (
    <VerificationBadge
      status={row.verificationStatus}
      verifier={row.verifiedByName}
      verifiedAt={row.verifiedAt}
      reason={row.rejectionReason}
    />
  );
}

/**
 * How it was paid: the actual payment entries' methods (each once, in entry order), or the legacy
 * instalment-level method when no entry has one. Null when neither is set.
 */
function paymentMethods(row: Pick<ReportRow, "actualPayments" | "method">) {
  const methods = [...new Set(row.actualPayments.map((entry) => entry.method).filter(Boolean))];
  return methods.length ? methods.join(", ") : row.method || null;
}

function Muted({ children }: { children: React.ReactNode }) {
  return <div className="text-xs text-muted-foreground">{children}</div>;
}

function Dash() {
  return <span className="text-subtle-foreground">—</span>;
}

export function ReportTable({ view, basis, rows }: { view: View; basis: Basis; rows: ReportRow[] }) {
  const receivedDate = usesReceivedDate(view, basis);
  const verification = showsVerification(view);
  const today = view === "missed" ? todayISO() : "";

  // The date that matters for this row. A row without a received date (only possible
  // outside the Received view) falls back to its due date, labelled as such.
  const dateFor = (row: ReportRow) =>
    receivedDate && row.dateReceived
      ? { date: row.dateReceived, fallback: false }
      : { date: row.dueDate, fallback: receivedDate };

  return (
    <>
      <ul className="divide-y divide-border md:hidden">
        {rows.map((row) => {
          const { date, fallback } = dateFor(row);
          const meta = [
            `${receivedDate && !fallback ? "Received" : "Due"} ${formatDisplayDate(date)}`,
            view === "missed" ? `${dayCount(daysOverdue(row.dueDate, today))} overdue` : null,
            view !== "missed" ? paymentMethods(row) : null,
          ].filter(Boolean);
          return (
            <li key={row.instalmentId} className="grid grid-cols-1 gap-1.5 px-4 py-3 text-[13px]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link
                    href={`/consultants/${row.consultantId}`}
                    className="font-medium text-foreground hover:underline"
                  >
                    {row.consultantName}
                  </Link>
                  <p className="truncate text-xs text-muted-foreground" title={planLine(row)}>
                    {planLine(row)}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <PrimaryAmount view={view} row={row} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground tabular">{meta.join(" · ")}</p>
              <div className="flex flex-wrap items-start gap-1.5">
                <StatusBadge status={row.status} />
                {verification ? <Verification row={row} /> : null}
              </div>
            </li>
          );
        })}
      </ul>

      <Table className="max-md:hidden">
        <TableHeader>
          <TableRow>
            <TableHead className="tabular">{receivedDate ? "Date received" : "Due date"}</TableHead>
            <TableHead>Consultant</TableHead>
            {view === "received" ? (
              <>
                <TableHead className="text-right tabular">Amount</TableHead>
                <TableHead>Account</TableHead>
              </>
            ) : view === "missed" ? (
              <>
                <TableHead className="text-right tabular">Overdue</TableHead>
                <TableHead className="text-right tabular">Outstanding</TableHead>
              </>
            ) : (
              <>
                <TableHead className="text-right tabular">Due</TableHead>
                <TableHead className="text-right tabular">Received</TableHead>
              </>
            )}
            <TableHead>Status</TableHead>
            {verification ? <TableHead>Verification</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const { date, fallback } = dateFor(row);
            return (
              <TableRow key={row.instalmentId}>
                <TableCell className="tabular">
                  {formatDisplayDate(date)}
                  {fallback ? <Muted>Due</Muted> : null}
                </TableCell>
                <TableCell className="max-w-72 min-w-44">
                  <Link
                    href={`/consultants/${row.consultantId}`}
                    className="font-medium text-foreground hover:underline"
                  >
                    {row.consultantName}
                  </Link>
                  <div className="truncate text-xs text-muted-foreground" title={planLine(row)}>
                    {planLine(row)}
                  </div>
                </TableCell>
                {view === "received" ? (
                  <>
                    <TableCell className="text-right tabular">
                      <PrimaryAmount view={view} row={row} />
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {paymentMethods(row) ? (
                        <span className="block max-w-48 truncate" title={paymentMethods(row) ?? undefined}>
                          {paymentMethods(row)}
                        </span>
                      ) : (
                        <Dash />
                      )}
                    </TableCell>
                  </>
                ) : view === "missed" ? (
                  <>
                    <TableCell className="text-right tabular">{dayCount(daysOverdue(row.dueDate, today))}</TableCell>
                    <TableCell className="text-right tabular">
                      <PrimaryAmount view={view} row={row} />
                    </TableCell>
                  </>
                ) : (
                  <>
                    <TableCell className="text-right tabular">
                      <Money cents={row.amountDueCents} currency={row.currency} />
                    </TableCell>
                    <TableCell className="text-right tabular">
                      {row.amountReceivedCents > 0 ? (
                        <Money cents={row.amountReceivedCents} currency={row.currency} />
                      ) : (
                        <Dash />
                      )}
                    </TableCell>
                  </>
                )}
                <TableCell>
                  <StatusBadge status={row.status} />
                </TableCell>
                {verification ? (
                  <TableCell className="min-w-40">
                    {row.verificationStatus === "NONE" ? <Dash /> : <Verification row={row} />}
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </>
  );
}

/** The amount a view is about, with its "of {due}" context line when it is only part of the instalment. */
function PrimaryAmount({ view, row }: { view: View; row: ReportRow }) {
  if (view === "received") {
    return (
      <>
        <Money cents={row.amountReceivedCents} currency={row.currency} className="font-medium" />
        {row.amountReceivedCents < row.amountDueCents ? (
          <Muted>
            of <Money cents={row.amountDueCents} currency={row.currency} />
          </Muted>
        ) : null}
      </>
    );
  }
  if (view === "missed") {
    return (
      <>
        <Money cents={row.outstandingCents} currency={row.currency} className="font-medium" />
        <Muted>
          of <Money cents={row.amountDueCents} currency={row.currency} />
        </Muted>
      </>
    );
  }
  return (
    <>
      <Money cents={row.amountDueCents} currency={row.currency} className="font-medium" />
      {row.amountReceivedCents > 0 ? (
        <Muted>
          received <Money cents={row.amountReceivedCents} currency={row.currency} />
        </Muted>
      ) : null}
    </>
  );
}

const EMPTY_COPY: Record<View, { title: string; description: string; filtered: string }> = {
  received: {
    title: "No payments received in this period",
    description: "Payments appear here once they are recorded.",
    filtered: "Try a wider date range or clear the filters.",
  },
  missed: {
    title: "Nothing overdue",
    description: "Every instalment due before today is paid in full.",
    filtered: "Nothing overdue matches these filters. Try clearing them.",
  },
  all: {
    title: "No instalments match",
    description: "Instalments appear here once a payment plan is added.",
    filtered: "Try a wider date range or clear the filters.",
  },
  closed: {
    title: "No plans closed early",
    description: "Plans closed before their last instalment appear here.",
    filtered: "Try a wider date range or clear the filters.",
  },
};

export function ReportEmptyState({ view, filtered }: { view: View; filtered: boolean }) {
  const copy = EMPTY_COPY[view];
  return <EmptyState bare title={copy.title} description={filtered ? copy.filtered : copy.description} />;
}
