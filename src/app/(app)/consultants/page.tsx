import Link from "next/link";
import Form from "next/form";
import type { Currency } from "@prisma/client";
import { Plus, Users } from "lucide-react";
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
import { cn } from "cn";

export const metadata = { title: "Consultants" };

export default async function ConsultantsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; currency?: string; archived?: string }>;
}) {
  const params = await searchParams;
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
        eyebrow="Profiles"
        title="Consultants"
        description="People placed into full-time roles who repay MiG on a monthly plan."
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
              className="w-full sm:w-40"
              selectClassName="w-full"
            >
              <option value="">USD and CAD</option>
              <option value="USD">USD only</option>
              <option value="CAD">CAD only</option>
            </NativeSelect>
            <label className="flex h-9 cursor-pointer items-center gap-2 text-sm text-muted-foreground select-none sm:px-1">
              <input
                type="checkbox"
                name="archived"
                value="1"
                defaultChecked={params.archived === "1"}
                className="size-4 cursor-pointer rounded-[4px] border-input accent-primary"
              />
              Include archived
            </label>
            <Button variant="outline" type="submit" className="sm:ml-auto">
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
            icon={Users}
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
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Consultant</TableHead>
                <TableHead>Currency</TableHead>
                <TableHead className="text-right">Plans</TableHead>
                <TableHead className="text-right">Contracted</TableHead>
                <TableHead className="text-right">Outstanding</TableHead>
                <TableHead className="text-right">Overdue</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {consultants.map((consultant) => (
                <TableRow key={consultant.id} className={cn(consultant.archived && "bg-muted/30")}>
                  <TableCell className="py-2">
                    <div className="flex items-center gap-3">
                      <ConsultantAvatar name={consultant.name} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/consultants/${consultant.id}`}
                            className="font-medium text-foreground outline-none hover:text-primary hover:underline focus-visible:underline"
                          >
                            {consultant.name}
                          </Link>
                          {consultant.archived ? <Badge variant="neutral">Archived</Badge> : null}
                        </div>
                        <p className="max-w-52 truncate text-xs text-muted-foreground sm:max-w-none">
                          {consultant.phone} · {consultant.email}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="tabular">
                      {consultant.currency}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right tabular text-muted-foreground">{consultant.planCount}</TableCell>
                  <TableCell className="text-right">
                    <Money cents={consultant.contractedCents} currency={consultant.currency} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Money
                      cents={consultant.outstandingCents}
                      currency={consultant.currency}
                      className={cn(consultant.outstandingCents > 0 ? "font-medium" : "text-muted-foreground")}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    {consultant.missedCount ? (
                      <Badge variant="danger" dot className="tabular">
                        {consultant.missedCount}
                      </Badge>
                    ) : (
                      <span className="text-subtle-foreground">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </DataTableShell>
    </div>
  );
}
