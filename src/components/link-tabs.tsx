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
      <ul className="flex min-w-max gap-5 border-b border-border">
        {items.map((item) => {
          const current = item.id === active;
          return (
            <li key={item.id}>
              <Link
                href={item.href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "relative -mb-px inline-flex h-10 items-center border-b-2 text-[13px] font-medium whitespace-nowrap transition-colors outline-none focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/25",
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
