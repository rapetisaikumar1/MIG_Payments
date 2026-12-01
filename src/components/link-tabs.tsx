import Link from "next/link";
import { cn } from "cn";

/**
 * URL-driven tabs: each tab is a <Link>, the active one gets aria-current="page".
 * Same look as `<Tabs variant="line">` but works in server components and keeps
 * the selection in the query string (e.g. /reports?view=missed).
 */
export function LinkTabs({
  items,
  active,
  label,
  className,
}: {
  items: readonly { id: string; label: React.ReactNode; href: string }[];
  active: string;
  label: string;
  className?: string;
}) {
  return (
    <nav aria-label={label} className={cn("-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0", className)}>
      <ul className="flex min-w-max gap-4 border-b border-border">
        {items.map((item) => {
          const current = item.id === active;
          return (
            <li key={item.id}>
              <Link
                href={item.href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "relative -mb-px inline-flex h-9 items-center border-b-2 text-[13px] font-medium whitespace-nowrap transition-colors outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  current
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:border-input hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * Segmented control made of links: a quick, mutually exclusive filter on ONE list
 * (e.g. users: All / Active / Inactive), with optional counts. Lives in the toolbar row,
 * left of the search. The active segment gets aria-current="page".
 *
 * LinkTabs vs SegmentedLinks:
 *   LinkTabs        switches between *views* of a page (different columns, totals or title),
 *                   sits directly under the PageHeader. e.g. /reports?view=missed
 *   SegmentedLinks  narrows the *same* table by one state, sits inside the toolbar. e.g. /users?status=active
 */
export function SegmentedLinks({
  items,
  active,
  label,
  className,
}: {
  items: readonly { id: string; label: React.ReactNode; href: string; count?: number }[];
  active: string;
  label: string;
  className?: string;
}) {
  return (
    <nav aria-label={label} data-toolbar="full" className={cn("flex", className)}>
      <ul className="inline-flex h-8 w-full items-center rounded-md bg-muted p-0.5 ring-1 ring-border ring-inset max-sm:h-9 sm:w-auto">
        {items.map((item) => {
          const current = item.id === active;
          return (
            <li key={item.id} className="flex h-full flex-1 sm:flex-none">
              <Link
                href={item.href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "inline-flex h-full w-full items-center justify-center gap-1.5 rounded-sm px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  current ? "bg-card text-foreground ring-1 ring-border" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
                {item.count !== undefined ? (
                  <span className="text-xs text-muted-foreground tabular">{item.count}</span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
