import { Fragment } from "react";
import Link from "next/link";

/**
 * Small breadcrumb trail for PageHeader's `eyebrow`:
 *   <Breadcrumbs items={[{ label: "Consultants", href: "/consultants" }, { label: "Jane Doe" }]} />
 * Items with `href` are links; the last item is plain text.
 */
export function Breadcrumbs({ items }: { items: { label: React.ReactNode; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex min-w-0 items-center gap-1.5 text-[13px] leading-5">
        {items.map((item, index) => (
          <Fragment key={index}>
            {index > 0 ? (
              <li aria-hidden className="text-subtle-foreground">
                /
              </li>
            ) : null}
            <li className="min-w-0 truncate">
              {item.href ? (
                <Link href={item.href} className="rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40">
                  {item.label}
                </Link>
              ) : (
                <span aria-current={index === items.length - 1 ? "page" : undefined}>
                  {item.label}
                </span>
              )}
            </li>
          </Fragment>
        ))}
      </ol>
    </nav>
  );
}
