import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { AddCurrencyButton, CurrencyRowActions } from "@/components/currencies/currency-actions";
import { requirePagePermission } from "@/lib/session";
import { listCurrencies, type CurrencyView } from "@/lib/services/currencies";
import { cn } from "cn";

export const metadata = { title: "Currencies" };

export default async function CurrenciesPage() {
  // The list loads alongside the session check and is returned only once it has passed.
  const currencies = await listCurrencies(requirePagePermission("currency:manage"));
  const active = currencies.filter((currency) => currency.active).length;
  const off = currencies.length - active;

  return (
    <div>
      <PageHeader
        title="Currencies"
        description="The currencies offered when recording an actual payment. For reference only — they never change amounts or totals."
        actions={<AddCurrencyButton />}
      />

      <DataTableShell
        footer={
          currencies.length ? (
            <span className="tabular">
              {currencies.length} {currencies.length === 1 ? "currency" : "currencies"} · {active} active
              {off ? ` · ${off} off` : ""}
            </span>
          ) : undefined
        }
      >
        {currencies.length === 0 ? (
          <EmptyState
            bare
            title="No currencies yet"
            description="Add one so it can be picked when recording an actual payment."
          />
        ) : (
          <>
            <ul className="divide-y divide-border md:hidden">
              {currencies.map((currency) => (
                <li key={currency.id} className="flex items-center gap-3 py-2.5 pr-2 pl-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <CurrencyCode currency={currency} />
                      <CurrencyName currency={currency} />
                      <CurrencyStatus active={currency.active} />
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground tabular">
                      <CurrencyUsage count={currency.usageCount} />
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center">
                    <CurrencyRowActions currency={currency} />
                  </div>
                </li>
              ))}
            </ul>
            <Table className="min-w-[640px] max-md:hidden">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-24">Code</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead className="w-28">Status</TableHead>
                  <TableHead className="w-36 text-right">Used by</TableHead>
                  <TableHead className="w-12">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {currencies.map((currency) => (
                  <TableRow key={currency.id}>
                    <TableCell>
                      <CurrencyCode currency={currency} />
                    </TableCell>
                    <TableCell className="max-w-0">
                      <CurrencyName currency={currency} />
                    </TableCell>
                    <TableCell>
                      <CurrencyStatus active={currency.active} />
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground tabular">
                      <CurrencyUsage count={currency.usageCount} />
                    </TableCell>
                    <TableCell className="py-1 pr-2! text-right">
                      <CurrencyRowActions currency={currency} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </DataTableShell>

      <p className="mt-2.5 text-xs text-muted-foreground">
        Turning a currency off hides it from new entries. Entries already saved keep their currency.
      </p>
    </div>
  );
}

function CurrencyCode({ currency }: { currency: CurrencyView }) {
  return (
    <span
      className={cn(
        "shrink-0 font-medium tracking-wide tabular",
        currency.active ? "text-foreground" : "text-muted-foreground",
      )}
    >
      {currency.code}
    </span>
  );
}

function CurrencyName({ currency }: { currency: CurrencyView }) {
  return (
    <p
      className={cn("truncate", currency.active ? "text-foreground" : "text-muted-foreground")}
      title={currency.name}
    >
      {currency.name}
    </p>
  );
}

function CurrencyStatus({ active }: { active: boolean }) {
  return active ? <Badge variant="success">Active</Badge> : <Badge variant="neutral">Off</Badge>;
}

function CurrencyUsage({ count }: { count: number }) {
  if (count === 0) return <>Not used</>;
  return (
    <>
      {count} {count === 1 ? "entry" : "entries"}
    </>
  );
}
