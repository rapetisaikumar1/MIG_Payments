import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableShell } from "@/components/data-table-shell";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import {
  AddPaymentMethodButton,
  MoveButtons,
  PaymentMethodRowActions,
} from "@/components/payment-methods/payment-method-actions";
import { requirePagePermission } from "@/lib/session";
import { listPaymentMethods, type PaymentMethodView } from "@/lib/services/payment-methods";
import { listActiveCurrencies } from "@/lib/services/currencies";
import { cn } from "cn";

export const metadata = { title: "Accounts" };

/** Accounts (the PaymentMethod model internally): where payments are received, each with its currency. */
export default async function AccountsPage() {
  // The list loads alongside the session check and is returned only once it has passed.
  const [methods, currencies] = await Promise.all([
    listPaymentMethods(requirePagePermission("payment_method:manage")),
    listActiveCurrencies(),
  ]);
  const active = methods.filter((method) => method.active).length;
  const last = methods.length - 1;

  return (
    <div>
      <PageHeader
        title="Accounts"
        description="The accounts payments are received into."
        actions={<AddPaymentMethodButton currencies={currencies} />}
      />

      <DataTableShell
        footer={
          methods.length ? (
            <span className="tabular">
              {methods.length} {methods.length === 1 ? "account" : "accounts"} · {active} active
              {methods.length - active ? ` · ${methods.length - active} off` : ""}
            </span>
          ) : undefined
        }
      >
        {methods.length === 0 ? (
          <EmptyState
            bare
            title="No accounts yet"
            description="Add the accounts payments are received into."
          />
        ) : (
          <>
            <ul className="divide-y divide-border md:hidden">
              {methods.map((method, index) => (
                <li key={method.id} className="flex items-center gap-3 py-2.5 pr-2 pl-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <MethodName method={method} />
                      <MethodStatus active={method.active} />
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground tabular">
                      <MethodCurrency currency={method.currency} /> · <MethodUsage count={method.usageCount} />
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <MoveButtons method={method} isFirst={index === 0} isLast={index === last} />
                    <PaymentMethodRowActions method={method} currencies={currencies} />
                  </div>
                </li>
              ))}
            </ul>
            <Table className="min-w-[640px] max-md:hidden">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-24">Order</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead className="w-28">Currency</TableHead>
                  <TableHead className="w-28">Status</TableHead>
                  <TableHead className="w-36 text-right">Used by</TableHead>
                  <TableHead className="w-12">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {methods.map((method, index) => (
                  <TableRow key={method.id}>
                    <TableCell className="py-1">
                      <MoveButtons method={method} isFirst={index === 0} isLast={index === last} />
                    </TableCell>
                    <TableCell className="max-w-0">
                      <MethodName method={method} />
                    </TableCell>
                    <TableCell className="tabular">
                      <MethodCurrency currency={method.currency} />
                    </TableCell>
                    <TableCell>
                      <MethodStatus active={method.active} />
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground tabular">
                      <MethodUsage count={method.usageCount} />
                    </TableCell>
                    <TableCell className="py-1 pr-2! text-right">
                      <PaymentMethodRowActions method={method} currencies={currencies} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </DataTableShell>

      <p className="mt-2.5 text-xs text-muted-foreground">
        Turning an account off hides it from new payments. Payments already saved keep their account.
      </p>
    </div>
  );
}

function MethodName({ method }: { method: PaymentMethodView }) {
  return (
    <p
      className={cn("truncate font-medium", method.active ? "text-foreground" : "text-muted-foreground")}
      title={method.name}
    >
      {method.name}
    </p>
  );
}

/** The account's currency code, or a muted dash when none is set yet. */
function MethodCurrency({ currency }: { currency: string | null }) {
  return currency ? <>{currency}</> : <span className="text-muted-foreground">—</span>;
}

function MethodStatus({ active }: { active: boolean }) {
  return active ? <Badge variant="success">Active</Badge> : <Badge variant="neutral">Off</Badge>;
}

function MethodUsage({ count }: { count: number }) {
  if (count === 0) return <>Not used</>;
  return (
    <>
      {count} {count === 1 ? "payment" : "payments"}
    </>
  );
}
