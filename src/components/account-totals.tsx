import { cn } from "cn";
import { DataTableShell } from "@/components/data-table-shell";
import { SectionHeader } from "@/components/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AccountTotal } from "@/lib/actual-payment-totals";
import { groupActualAmount } from "@/lib/actual-payments-client";

/**
 * Actual payment entries added up per account and currency. Reference only: these amounts are
 * never part of any other total on the page, and different currencies are never summed together
 * (one row per account + currency, no grand total). Renders nothing when there are no entries.
 * Same section recipe as the Overview's "Needs attention": SectionHeader + DataTableShell, mt-8.
 */
export function AccountTotals({
  totals,
  title = "Actual payments by account",
  description = "For reference only. Not included in any totals above.",
  className,
}: {
  totals: AccountTotal[];
  title?: string;
  description?: string;
  className?: string;
}) {
  if (totals.length === 0) return null;

  return (
    <section className={cn("mt-8", className)}>
      <SectionHeader title={title} description={description} />
      <DataTableShell>
        {/* Phones: stacked rows instead of a sideways-scrolling table. */}
        <ul className="divide-y divide-border sm:hidden">
          {totals.map((total) => (
            <li key={rowKey(total)} className="flex items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <AccountName account={total.account} className="block text-[13px] font-medium break-words" />
                <p className="text-xs text-muted-foreground tabular">{entriesLabel(total.entries)}</p>
              </div>
              <span className="shrink-0 text-[13px] font-medium whitespace-nowrap tabular">
                {total.currency} {groupActualAmount(total.amount)}
              </span>
            </li>
          ))}
        </ul>
        <Table className="max-sm:hidden">
          <TableHeader>
            <TableRow>
              <TableHead>Account</TableHead>
              <TableHead>Currency</TableHead>
              <TableHead className="text-right tabular">Received</TableHead>
              <TableHead className="text-right tabular">Entries</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {totals.map((total) => (
              <TableRow key={rowKey(total)}>
                <TableCell className="max-w-80">
                  <AccountName account={total.account} className="block truncate font-medium" />
                </TableCell>
                <TableCell>{total.currency}</TableCell>
                <TableCell className="text-right font-medium tabular">{groupActualAmount(total.amount)}</TableCell>
                <TableCell className="text-right tabular">{total.entries}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </DataTableShell>
    </section>
  );
}

function AccountName({ account, className }: { account: string | null; className?: string }) {
  return account ? (
    <span className={className} title={account}>
      {account}
    </span>
  ) : (
    <span className={cn(className, "font-normal text-muted-foreground")}>No account</span>
  );
}

function rowKey(total: AccountTotal): string {
  return `${total.account === null ? "\u0000" : `a:${total.account}`}|${total.currency}`;
}

function entriesLabel(entries: number): string {
  return `${entries} ${entries === 1 ? "entry" : "entries"}`;
}
