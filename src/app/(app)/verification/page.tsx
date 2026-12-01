import Link from "next/link";
import Form from "next/form";
import type { Currency } from "@prisma/client";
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
import { formatDisplayDate } from "@/lib/dates";
import { listVerificationQueue } from "@/lib/queries";
import { allowManagerSelfVerification, can } from "@/lib/permissions";
import { requirePagePermission } from "@/lib/session";
import { firstParams, type SearchParamValue } from "@/lib/search-params";
import { cn } from "cn";

export const metadata = { title: "Pending verification" };

export default async function VerificationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, SearchParamValue>>;
}) {
  const user = await requirePagePermission("payment:verify");
  const params = firstParams(await searchParams, ["status", "currency", "q"] as const);
  const currency = params.currency === "USD" || params.currency === "CAD" ? (params.currency as Currency) : "";
  const status =
    params.status === "CONFIRMED" || params.status === "REJECTED" || params.status === "ALL" ? params.status : "PENDING";
  const queue = await listVerificationQueue({ status, currency, q: params.q });
  const selfCheck = !allowManagerSelfVerification();

  // One line per payment once the list itself is at least 62rem wide (a container query, so the
  // sidebar, scrollbars and font rendering can't push it into overlap); stacked rows below that.
  const columns =
    "@min-[62rem]:grid-cols-[minmax(0,1.6fr)_5.75rem_6rem_minmax(0,1fr)_minmax(0,0.8fr)_4.5rem_8.75rem_9.25rem]";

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
              <option value="">USD and CAD</option>
              <option value="USD">USD</option>
              <option value="CAD">CAD</option>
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
              <span title="Method / Reference">Method / Reference</span>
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
                          title={`${row.phone} · ${row.email}`}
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
                    <div className="text-muted-foreground tabular @min-[62rem]:text-foreground">
                      <span className="@min-[62rem]:hidden">Due </span>
                      {formatDisplayDate(row.dueDate)}
                    </div>
                    <div className="text-right @max-[62rem]:-order-1">
                      <Money cents={row.amountReceivedCents} currency={row.currency} className="font-medium" />
                      <p className="text-xs text-muted-foreground tabular">
                        {row.dateReceived ? formatDisplayDate(row.dateReceived) : "No date received"}
                      </p>
                    </div>
                    <div className="min-w-0 @max-[62rem]:text-right">
                      <p className="truncate">{row.method ?? <span className="text-subtle-foreground">—</span>}</p>
                      {row.reference ? (
                        <p className="truncate text-xs text-muted-foreground" title={row.reference}>
                          {row.reference}
                        </p>
                      ) : null}
                    </div>
                    <div className="min-w-0 truncate text-muted-foreground @min-[62rem]:text-foreground" title={row.recordedByName || "unknown"}>
                      <span className="@min-[62rem]:hidden">Recorded by </span>
                      {row.recordedByName || "unknown"}
                    </div>
                    <div className="@max-[62rem]:flex @max-[62rem]:justify-end [&_button]:size-8">
                      {row.proofs.length ? (
                        <ProofGallery proofs={row.proofs} />
                      ) : (
                        <span className="text-subtle-foreground @max-[62rem]:hidden">—</span>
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
