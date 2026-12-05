import Link from "next/link";
import Form from "next/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { DataTableShell, SearchInput, toolbarClasses } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { Money } from "@/components/money";
import { StatCard, StatGrid } from "@/components/stat-card";
import { PageHeader } from "@/components/page-header";
import { ProofGallery } from "@/components/proof-picker";
import { StatusBadge } from "@/components/status-badge";
import { VerificationActions } from "@/components/verification-actions";
import { VerificationBadge } from "@/components/verification-badge";
import { groupActualAmount } from "@/lib/actual-payments-client";
import { formatDisplayDate } from "@/lib/dates";
import { listVerificationQueue, type ReportRow } from "@/lib/queries";
import { allowManagerSelfVerification, can } from "@/lib/permissions";
import { loadEarly, requirePagePermission } from "@/lib/session";
import { currencyOptions, listActiveCurrencies } from "@/lib/services/currencies";
import { firstParams, type SearchParamValue } from "@/lib/search-params";
import { cn } from "cn";

export const metadata = { title: "Pending verification" };

export default async function VerificationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, SearchParamValue>>;
}) {
  const params = firstParams(await searchParams, ["status", "currency", "q"] as const);
  const currency = params.currency && /^[A-Z]{3}$/.test(params.currency) ? params.currency : "";
  const status =
    params.status === "CONFIRMED" || params.status === "REJECTED" || params.status === "ALL" ? params.status : "PENDING";
  // Loaded alongside the session check; used only once the check has passed.
  const queueLoad = loadEarly(listVerificationQueue({ status, currency, q: params.q }));
  const currenciesLoad = loadEarly(listActiveCurrencies());
  const user = await requirePagePermission("payment:verify");
  const [queue, currencies] = await Promise.all([queueLoad, currenciesLoad]);
  const selfCheck = !allowManagerSelfVerification();

  // One line per payment once the list itself is at least 62rem wide (a container query, so the
  // sidebar, scrollbars and font rendering can't push it into overlap); stacked rows below that.
  const columns =
    "@min-[62rem]:grid-cols-[minmax(0,1.3fr)_5.75rem_6rem_minmax(0,1.4fr)_minmax(0,0.8fr)_4.5rem_8.75rem_9.25rem]";

  return (
    <div>
      <PageHeader
        title="Pending verification"
        description={
          selfCheck ? (
            "Whoever recorded a payment cannot confirm it unless their role allows confirming their own payments (Super Admin always can)."
          ) : (
            <span className="text-warning">
              Self-confirmation is on. Anyone who can verify payments can confirm payments they recorded.
            </span>
          )
        }
      />
      <StatGrid>
        <StatCard label="Waiting" value={String(queue.counts.PENDING)} href="/verification?status=PENDING" hint="Awaiting verification" />
        <StatCard label="Confirmed" value={String(queue.counts.CONFIRMED)} href="/verification?status=CONFIRMED" />
        <StatCard
          label="Rejected"
          value={String(queue.counts.REJECTED)}
          tone={queue.counts.REJECTED ? "danger" : "default"}
          href="/verification?status=REJECTED"
        />
      </StatGrid>
      <DataTableShell
        className="mt-8"
        title={
          <>
            Queue
            <Badge variant="secondary" className="tabular">
              {queue.rows.length}
            </Badge>
          </>
        }
        toolbar={
          <Form className={toolbarClasses} action="/verification">
            <SearchInput name="q" defaultValue={params.q ?? ""} placeholder="Search consultant" aria-label="Search consultant" />
            <NativeSelect name="status" defaultValue={status} aria-label="Verification status" className="max-sm:basis-full" selectClassName="w-full">
              <option value="PENDING">Pending verification</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="REJECTED">Rejected</option>
              <option value="ALL">All reviewed states</option>
            </NativeSelect>
            <NativeSelect name="currency" defaultValue={currency} aria-label="Currency" selectClassName="w-full">
              <option value="">All currencies</option>
              {currencyOptions(currencies, currency).map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </NativeSelect>
            <Button type="submit" variant="outline">
              Filter
            </Button>
          </Form>
        }
      >
        {queue.rows.length === 0 ? (
          <EmptyState
            bare
            title="Nothing in this queue"
            description="Recorded payments show up here until someone who can verify payments confirms them."
          />
        ) : (
          <div className="@container text-[13px] leading-5">
            <div
              className={cn(
                "hidden h-8 items-center gap-x-3 border-b border-border bg-muted px-4 text-xs font-medium whitespace-nowrap text-muted-foreground @min-[62rem]:grid [&>span]:truncate",
                columns,
              )}
            >
              <span>Consultant</span>
              <span>Due</span>
              <span className="text-right">Received</span>
              <span title="Actual payment (reference only, not counted in any totals)" className="pl-4">Actual payment</span>
              <span>Recorded by</span>
              <span>Screenshot</span>
              <span>Status</span>
              <span className="text-right">Actions</span>
            </div>
            <ul className="divide-y divide-border">
              {queue.rows.map((row) => {
                const own = row.recordedById === user.id;
                const canConfirm = can(user, "payment:verify_own") || !own || !selfCheck;
                return (
                  <li
                    key={row.instalmentId}
                    className={cn(
                      "grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 px-4 py-3 transition-colors hover:bg-muted/40 @min-[62rem]:items-center @min-[62rem]:gap-y-2 @min-[62rem]:py-2.5",
                      columns,
                    )}
                  >
                    <div className="min-w-0 @max-[62rem]:-order-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Link
                          href={`/consultants/${row.consultantId}`}
                          className="truncate font-medium text-foreground hover:underline"
                          title={row.consultantName}
                        >
                          {row.consultantName}
                        </Link>
                        <StatusBadge status={row.status} />
                      </div>
                      <p className="truncate text-xs text-muted-foreground" title={`${row.planLabel} · instalment ${row.sequence}`}>
                        {row.planLabel} <span className="text-subtle-foreground">·</span> instalment{" "}
                        <span className="tabular">{row.sequence}</span>
                      </p>
                    </div>
                    <div className="min-w-0 text-xs text-muted-foreground @min-[62rem]:text-[13px] @min-[62rem]:text-foreground">
                      <span className="@min-[62rem]:hidden">Due </span>
                      <span className="tabular">{formatDisplayDate(row.dueDate)}</span>
                      {/* Block layout: who recorded it shares the due-date line instead of taking its own row. */}
                      {/* On a narrow list (phones) the two facts stack instead of wrapping mid-name. */}
                      <span className="@max-[30rem]:block @min-[62rem]:hidden">
                        <span className="@max-[30rem]:hidden">
                          {" "}
                          <span className="text-subtle-foreground">·</span>{" "}
                        </span>
                        Recorded by {row.recordedByName || "unknown"}
                      </span>
                    </div>
                    <div className="text-right @max-[62rem]:-order-1">
                      <Money cents={row.amountReceivedCents} currency={row.currency} className="font-medium" />
                      <p className="text-xs text-muted-foreground tabular">
                        {row.dateReceived ? formatDisplayDate(row.dateReceived) : "No date received"}
                      </p>
                    </div>
                    <div className="min-w-0 @max-[62rem]:text-right @min-[62rem]:pl-4">
                      <ActualPaymentSummary row={row} />
                    </div>
                    <div className="min-w-0 truncate @max-[62rem]:hidden" title={row.recordedByName || "unknown"}>
                      {row.recordedByName || "unknown"}
                    </div>
                    <div
                      className={cn(
                        "[&_button]:size-8 @max-[62rem]:col-start-2 @max-[62rem]:flex @max-[62rem]:justify-end",
                        row.proofs.length ? null : "@max-[62rem]:hidden",
                      )}
                    >
                      {row.proofs.length === 0 ? (
                        <span className="text-subtle-foreground">—</span>
                      ) : row.proofs.length <= 2 ? (
                        <ProofGallery proofs={row.proofs} />
                      ) : (
                        <>
                          {/* Block layout has room for every thumbnail. */}
                          <div className="@min-[62rem]:hidden">
                            <ProofGallery proofs={row.proofs} />
                          </div>
                          {/* One line in the table: the first thumbnail, then "+N" to the consultant page that shows them all. */}
                          <div className="hidden items-center gap-1.5 @min-[62rem]:flex">
                            <ProofGallery proofs={row.proofs.slice(0, 1)} />
                            <Link
                              href={`/consultants/${row.consultantId}`}
                              className="text-xs font-medium text-muted-foreground tabular hover:text-foreground hover:underline"
                              title={`${row.proofs.length - 1} more screenshots on the consultant page`}
                              aria-label={`${row.proofs.length - 1} more screenshots on the consultant page`}
                            >
                              +{row.proofs.length - 1}
                            </Link>
                          </div>
                        </>
                      )}
                    </div>
                    <div className="min-w-0">
                      <VerificationBadge
                        status={row.verificationStatus}
                        verifier={row.verifiedByName}
                        verifiedAt={row.verifiedAt}
                        reason={row.rejectionReason}
                      />
                    </div>
                    {row.verificationStatus === "PENDING" || row.verificationStatus === "REJECTED" ? (
                      <VerificationActions
                        instalmentId={row.instalmentId}
                        canConfirm={canConfirm}
                        blockedReason={
                          canConfirm
                            ? null
                            : "You recorded this payment. Someone else who can verify payments needs to confirm it."
                        }
                      />
                    ) : (
                      <p className="text-right text-xs text-muted-foreground">Already confirmed.</p>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </DataTableShell>
    </div>
  );
}

/** Entries listed before the rest collapse into "+N more". */
const SUMMARY_ENTRIES = 3;

/**
 * The Actual payment column: the reference-only entries, one per line ("MIG USA · USD 1,000.00"),
 * at most three and then "+N more" (all of them in its tooltip). Without entries, any legacy
 * instalment-level method / reference, muted; otherwise "—". Never totalled or compared.
 */
function ActualPaymentSummary({ row }: { row: Pick<ReportRow, "actualPayments" | "method" | "reference"> }) {
  const entries = row.actualPayments.map((entry) => ({
    method: entry.method,
    amount: `${entry.currency} ${groupActualAmount(entry.amount)}`,
  }));
  const text = (entry: (typeof entries)[number]) => (entry.method ? `${entry.method} · ${entry.amount}` : entry.amount);
  if (!entries.length) {
    const legacy = [row.method, row.reference].filter((value): value is string => !!value);
    if (!legacy.length) return <span className="text-subtle-foreground">—</span>;
    return (
      <div className="text-xs text-muted-foreground">
        {legacy.map((value, index) => (
          <p key={index} className="truncate" title={`Earlier record: ${value}`}>
            {value}
          </p>
        ))}
      </div>
    );
  }
  const shown = entries.slice(0, SUMMARY_ENTRIES);
  const hidden = entries.slice(SUMMARY_ENTRIES);
  return (
    <ul className="grid gap-0.5 text-xs" data-slot="verification-actual-payments">
      {shown.map((entry, index) => (
        // A long method name is cut short first; the amount always shows in full (whole line in the tooltip).
        <li key={index} className="flex min-w-0 whitespace-nowrap @max-[62rem]:justify-end" title={text(entry)}>
          {entry.method ? (
            <>
              <span className="min-w-0 truncate">{entry.method}</span>
              <span className="shrink-0 text-subtle-foreground">&nbsp;·&nbsp;</span>
            </>
          ) : null}
          <span className="shrink-0 tabular">{entry.amount}</span>
        </li>
      ))}
      {hidden.length ? (
        <li className="text-muted-foreground" title={hidden.map(text).join("\n")}>
          +{hidden.length} more
        </li>
      ) : null}
    </ul>
  );
}
