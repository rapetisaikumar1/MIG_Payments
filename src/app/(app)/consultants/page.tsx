import Link from "next/link";
import Form from "next/form";
import type { Currency } from "@prisma/client";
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
import { listConsultants } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { requirePagePermission } from "@/lib/session";
import { firstParams, type SearchParamValue } from "@/lib/search-params";
import { cn } from "cn";

export const metadata = { title: "Consultants" };

export default async function ConsultantsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, SearchParamValue>>;
}) {
  const params = firstParams(await searchParams, ["q", "currency", "archived"] as const);
  const currency = params.currency === "USD" || params.currency === "CAD" ? (params.currency as Currency) : "";
  const user = await requirePagePermission("consultant:view");
  const canCreate = user ? can(user, "consultant:create") : false;
  const consultants = await listConsultants({
    q: params.q,
    currency,
    archived: params.archived === "1",
  });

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
          <Form className={toolbarClasses} action="/consultants">
            <SearchInput
              name="q"
              defaultValue={params.q ?? ""}
              placeholder="Search name, email, or phone"
              aria-label="Search consultants"
            />
            <NativeSelect
              name="currency"
              defaultValue={currency}
              aria-label="Currency"
              className="sm:w-40"
              selectClassName="w-full"
            >
              <option value="">USD and CAD</option>
              <option value="USD">USD only</option>
              <option value="CAD">CAD only</option>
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
                      {consultant.archived ? <Badge variant="neutral">Archived</Badge> : null}
                    </div>
                    <Money
                      cents={consultant.outstandingCents}
                      currency={consultant.currency}
                      className={cn("shrink-0 text-[13px]", consultant.outstandingCents > 0 ? "font-medium" : "text-muted-foreground")}
                    />
                  </div>
                  <p className="truncate text-xs text-muted-foreground" title={`${consultant.phone} · ${consultant.email}`}>
                    {consultant.phone} · {consultant.email}
                  </p>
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
                          {consultant.archived ? <Badge variant="neutral">Archived</Badge> : null}
                        </div>
                        <p className="max-w-52 truncate text-xs text-muted-foreground sm:max-w-none" title={`${consultant.phone} · ${consultant.email}`}>
                          {consultant.phone} · {consultant.email}
                        </p>
                      </div>
                    </div>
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
