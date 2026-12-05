import Link from "next/link";
import Form from "next/form";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConsultantAvatar } from "@/components/consultant-avatar";
import { DataTableShell, SearchInput, toolbarClasses } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { listConsultants, type ConsultantStatus } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { loadEarly, requirePagePermission } from "@/lib/session";
import { currencyOptions, listActiveCurrencies } from "@/lib/services/currencies";
import { firstParams, type SearchParamValue } from "@/lib/search-params";
import { cn } from "cn";

export const metadata = { title: "Consultants" };

export default async function ConsultantsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, SearchParamValue>>;
}) {
  const params = firstParams(await searchParams, ["q", "currency", "archived"] as const);
  const currency = params.currency && /^[A-Z]{3}$/.test(params.currency) ? params.currency : "";
  // Loaded alongside the session check; used only once the check has passed.
  const consultantsLoad = loadEarly(listConsultants({ q: params.q, currency, archived: params.archived === "1" }));
  const currenciesLoad = loadEarly(listActiveCurrencies());
  const user = await requirePagePermission("consultant:view");
  const canCreate = user ? can(user, "consultant:create") : false;
  const [consultants, currencies] = await Promise.all([consultantsLoad, currenciesLoad]);

  const filtered = Boolean(params.q?.trim()) || Boolean(currency) || params.archived === "1";

  return (
    <div>
      <PageHeader
        title="Consultants"
        actions={
          canCreate ? (
            <Link href="/consultants/new" className={cn(buttonVariants())}>
              <Plus />
              New consultant
            </Link>
          ) : null
        }
      />
      <DataTableShell
        toolbar={
          <Form key={`${params.q ?? ""}|${currency ?? ""}|${params.archived ?? ""}`} className={toolbarClasses} action="/consultants">
            <SearchInput
              name="q"
              defaultValue={params.q ?? ""}
              placeholder="Search name"
              aria-label="Search consultants"
            />
            <NativeSelect
              name="currency"
              defaultValue={currency}
              aria-label="Currency"
              className="sm:w-40"
              selectClassName="w-full"
            >
              <option value="">All currencies</option>
              {currencyOptions(currencies, currency).map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </NativeSelect>
            <label className="flex h-8 cursor-pointer items-center gap-2 text-[13px] whitespace-nowrap text-foreground select-none max-sm:h-9 sm:px-1">
              <input
                type="checkbox"
                name="archived"
                value="1"
                defaultChecked={params.archived === "1"}
                className="size-4 cursor-pointer rounded-sm border-input accent-primary"
              />
              Include archived
            </label>
            <Button variant="outline" type="submit">
              Filter
            </Button>
          </Form>
        }
        footer={
          consultants.length ? (
            <span className="tabular">
              {consultants.length} {consultants.length === 1 ? "consultant" : "consultants"}
            </span>
          ) : undefined
        }
      >
        {consultants.length === 0 ? (
          <EmptyState
            bare
            title="No consultants match"
            description={canCreate ? "Create a profile when a candidate accepts a full-time offer." : "Try a different search."}
            action={
              <>
                {filtered ? (
                  <Link href="/consultants" className={cn(buttonVariants({ variant: "outline" }))}>
                    Clear filters
                  </Link>
                ) : null}
                {canCreate ? (
                  <Link href="/consultants/new" className={cn(buttonVariants())}>
                    <Plus />
                    New consultant
                  </Link>
                ) : null}
              </>
            }
          />
        ) : (
          <>
          <ul className="divide-y divide-border md:hidden">
            {consultants.map((consultant) => (
              <li key={consultant.id} className={cn("flex items-start gap-3 px-4 py-3", consultant.archived && "bg-muted/30")}>
                <ConsultantAvatar name={consultant.name} className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <Link href={`/consultants/${consultant.id}`} className="truncate text-[13px] font-medium text-foreground hover:underline" title={consultant.name}>
                        {consultant.name}
                      </Link>
                      <ConsultantStatusBadge status={consultant.status} />
                    </div>
                    <Money
                      cents={consultant.outstandingCents}
                      currency={consultant.currency}
                      className={cn("shrink-0 text-[13px]", consultant.outstandingCents > 0 ? "font-medium" : "text-muted-foreground")}
                    />
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                    <span className="tabular">
                      {consultant.planCount} {consultant.planCount === 1 ? "plan" : "plans"} · <Money cents={consultant.contractedCents} currency={consultant.currency} /> contracted
                    </span>
                    {consultant.missedCount ? (
                      <span className="shrink-0 font-medium text-danger tabular">{consultant.missedCount} overdue</span>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <Table className="max-md:hidden">
            <TableHeader>
              <TableRow>
                <TableHead>Consultant</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Currency</TableHead>
                <TableHead className="text-right tabular">Plans</TableHead>
                <TableHead className="text-right tabular">Contracted</TableHead>
                <TableHead className="text-right tabular">Outstanding</TableHead>
                <TableHead className="text-right tabular">Overdue</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {consultants.map((consultant) => (
                <TableRow key={consultant.id} className={cn(consultant.archived && "bg-muted/30")}>
                  <TableCell className="py-2">
                    <div className="flex items-center gap-2.5">
                      <ConsultantAvatar name={consultant.name} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/consultants/${consultant.id}`}
                            className="font-medium text-foreground outline-none hover:underline focus-visible:underline"
                          >
                            {consultant.name}
                          </Link>
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <ConsultantStatusBadge status={consultant.status} />
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{consultant.currency}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular text-muted-foreground">{consultant.planCount}</TableCell>
                  <TableCell className="text-right tabular">
                    <Money cents={consultant.contractedCents} currency={consultant.currency} />
                  </TableCell>
                  <TableCell className="text-right tabular">
                    <Money
                      cents={consultant.outstandingCents}
                      currency={consultant.currency}
                      className={cn(consultant.outstandingCents > 0 ? "font-medium" : "text-muted-foreground")}
                    />
                  </TableCell>
                  <TableCell className="text-right tabular">
                    {consultant.missedCount ? (
                      <span className="tabular font-medium text-danger">{consultant.missedCount}</span>
                    ) : (
                      <span className="text-subtle-foreground">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </>
        )}
      </DataTableShell>
    </div>
  );
}

const STATUS_BADGE: Record<ConsultantStatus, { label: string; variant: "success" | "danger" | "info" | "neutral" | "outline"; hint: string }> = {
  OVERDUE: { label: "Overdue", variant: "danger", hint: "An instalment is past due and not fully paid" },
  ACTIVE: { label: "Active", variant: "success", hint: "Has an active plan and is up to date" },
  COMPLETED: { label: "Completed", variant: "info", hint: "All plans are paid in full" },
  CLOSED: { label: "Closed", variant: "neutral", hint: "Only plans that were closed early or cancelled" },
  NO_PLANS: { label: "No plans", variant: "outline", hint: "No payment plan yet" },
  ARCHIVED: { label: "Archived", variant: "neutral", hint: "Profile is archived" },
};

function ConsultantStatusBadge({ status }: { status: ConsultantStatus }) {
  const badge = STATUS_BADGE[status];
  return (
    <Badge variant={badge.variant} title={badge.hint} className="shrink-0">
      {badge.label}
    </Badge>
  );
}
