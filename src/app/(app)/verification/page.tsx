import Link from "next/link";
import Form from "next/form";
import type { Currency } from "@prisma/client";
import { CircleCheck, CircleX, Hourglass, Inbox, ShieldCheck, TriangleAlert, UserRound } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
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

export const metadata = { title: "Pending verification" };

export default async function VerificationPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; currency?: string; q?: string }>;
}) {
  const user = await requirePagePermission("payment:verify");
  const params = await searchParams;
  const currency = params.currency === "USD" || params.currency === "CAD" ? (params.currency as Currency) : "";
  const status = params.status || "PENDING";
  const queue = await listVerificationQueue({ status, currency, q: params.q });
  const selfCheck = !allowManagerSelfVerification();

  return (
    <div>
      <PageHeader
        eyebrow="Review"
        title="Pending verification"
        description="Every receipt starts here. Confirm it after you have looked at the amount and the screenshot, or reject it with a reason."
      />
      <StatGrid className="sm:grid-cols-3 xl:grid-cols-3">
        <StatCard
          label="Waiting"
          value={String(queue.counts.PENDING)}
          icon={Hourglass}
          tone="violet"
          href="/verification?status=PENDING"
          hint="Awaiting verification"
        />
        <StatCard
          label="Confirmed"
          value={String(queue.counts.CONFIRMED)}
          icon={CircleCheck}
          tone="success"
          href="/verification?status=CONFIRMED"
        />
        <StatCard
          label="Rejected"
          value={String(queue.counts.REJECTED)}
          icon={CircleX}
          tone={queue.counts.REJECTED ? "danger" : "default"}
          href="/verification?status=REJECTED"
        />
      </StatGrid>
      {selfCheck ? (
        <Alert className="mt-4">
          <ShieldCheck />
          <AlertDescription>
            Whoever recorded a payment cannot confirm it unless their role allows confirming their own payments (Super Admin
            always can). Turn on{" "}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs font-medium text-foreground">ALLOW_MANAGER_SELF_VERIFICATION</code> only if everyone who verifies payments should be allowed to confirm their own receipts.
          </AlertDescription>
        </Alert>
      ) : (
        <Alert variant="warning" className="mt-4">
          <TriangleAlert />
          <AlertDescription className="text-foreground">
            Self-confirmation is on. Anyone who can verify payments can confirm payments they recorded.
          </AlertDescription>
        </Alert>
      )}
      <DataTableShell
        className="mt-6"
        title="Queue"
        actions={<Badge variant="secondary">{queue.rows.length}</Badge>}
        toolbar={
          <Form className={toolbarClasses} action="/verification">
            <NativeSelect name="status" defaultValue={status} aria-label="Verification status" className="w-full sm:w-auto" selectClassName="w-full">
              <option value="PENDING">Pending verification</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="REJECTED">Rejected</option>
              <option value="ALL">All reviewed states</option>
            </NativeSelect>
            <NativeSelect name="currency" defaultValue={currency} aria-label="Currency" className="w-full sm:w-auto" selectClassName="w-full">
              <option value="">USD and CAD</option>
              <option value="USD">USD</option>
              <option value="CAD">CAD</option>
            </NativeSelect>
            <SearchInput name="q" defaultValue={params.q ?? ""} placeholder="Search consultant" aria-label="Search consultant" />
            <Button type="submit" variant="outline">
              Filter
            </Button>
          </Form>
        }
      >
        {queue.rows.length === 0 ? (
          <EmptyState
            bare
            icon={Inbox}
            title="Nothing in this queue"
            description="Recorded payments show up here until someone who can verify payments confirms them."
          />
        ) : (
          <ul className="divide-y divide-border">
            {queue.rows.map((row) => {
              const own = row.recordedById === user.id;
              const canConfirm = can(user, "payment:verify_own") || !own || !selfCheck;
              return (
                <li
                  key={row.instalmentId}
                  className="grid gap-4 px-4 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_17rem]"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Link href={`/consultants/${row.consultantId}`} className="font-medium text-foreground hover:underline">
                        {row.consultantName}
                      </Link>
                      <StatusBadge status={row.status} />
                    </div>
                    <p className="mt-0.5 text-[13px] text-muted-foreground">
                      {row.planLabel} · instalment {row.sequence} · due {formatDisplayDate(row.dueDate)}
                    </p>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {row.phone} · {row.email}
                    </p>
                    <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                      <UserRound aria-hidden className="size-3.5" />
                      Recorded by {row.recordedByName || "unknown"}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">Received</p>
                    <p className="text-lg leading-tight font-semibold tracking-[-0.01em]">
                      <Money cents={row.amountReceivedCents} currency={row.currency} />
                    </p>
                    <p className="mt-0.5 text-[13px] text-muted-foreground">
                      {row.dateReceived ? `on ${formatDisplayDate(row.dateReceived)}` : "No date received"}
                      {row.method ? ` · ${row.method}` : ""}
                      {row.reference ? ` · ${row.reference}` : ""}
                    </p>
                    <div className="mt-2">
                      <VerificationBadge
                        status={row.verificationStatus}
                        verifier={row.verifiedByName}
                        verifiedAt={row.verifiedAt}
                        reason={row.rejectionReason}
                      />
                    </div>
                    <p className="mt-3 mb-1 text-xs text-muted-foreground">Screenshot</p>
                    <ProofGallery proofs={row.proofs} />
                  </div>
                  <div className="md:col-span-2 xl:col-span-1">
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
                      <p className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
                        <CircleCheck aria-hidden className="size-4 text-success" />
                        Already confirmed.
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </DataTableShell>
    </div>
  );
}
