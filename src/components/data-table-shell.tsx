import { Search } from "lucide-react";
import { cn } from "cn";
import { Input } from "@/components/ui/input";

/**
 * Table section. Layout (each slot optional):
 *   [title / description ................ actions]   section heading, outside the box
 *   [toolbar: search + filters + Filter button   ]   one compact row, outside the box
 *   ┌───────────────────────────────────────────┐
 *   │ children: <Table> (scrolls horizontally)   │   single hairline-bordered container
 *   │ footer: counts / pagination / totals       │
 *   └───────────────────────────────────────────┘
 */
export function DataTableShell({
  title,
  description,
  actions,
  toolbar,
  footer,
  children,
  className,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  toolbar?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section data-slot="data-table-shell" className={cn("min-w-0", className)}>
      {title || actions ? (
        <div className="mb-2.5 flex flex-wrap items-end justify-between gap-x-4 gap-y-1.5">
          <div className="min-w-0 flex-[1_1_12rem]">
            {title ? <h2 className="flex items-center gap-2 text-sm leading-6 font-semibold text-foreground">{title}</h2> : null}
            {description ? <p className="text-[13px] leading-5 text-muted-foreground">{description}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2 text-[13px]">{actions}</div> : null}
        </div>
      ) : null}
      {toolbar ? <div className="mb-3">{toolbar}</div> : null}
      <div className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
        <div className="w-full overflow-x-auto">{children}</div>
        {footer ? (
          <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2 text-xs text-muted-foreground">
            {footer}
          </div>
        ) : null}
      </div>
    </section>
  );
}

/**
 * Filter toolbar. The same recipe on every list page:
 *   desktop  one wrapping row of 32px controls, 8px gaps, `Filter` button last
 *   phones   2-up grid: each control half width, a control alone on its row grows to full width,
 *            `SearchInput` and `<ToolbarGroup full>` (date ranges) always span the row
 * The rules live in globals.css (`.toolbar`) so they work on any element, e.g. a next/form:
 *   <Form action="/x" className={toolbarClasses}> <SearchInput name="q" /> <NativeSelect name="status">…</NativeSelect> <Button variant="outline">Filter</Button> </Form>
 */
export const toolbarClasses = "toolbar";

export function DataTableToolbar({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn(toolbarClasses, className)}>{children}</div>;
}

/**
 * Several controls that belong together inside a toolbar (a from–to date range, `Filter` + `Clear`).
 * Counts as one toolbar item; on phones its children share the space equally.
 * `full`: always take a whole row on phones (date ranges).
 */
export function ToolbarGroup({ full = false, className, children }: { full?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <div data-toolbar={full ? "full" : undefined} className={cn("flex min-w-0 items-center gap-2 max-sm:*:min-w-0 max-sm:*:flex-1", className)}>
      {children}
    </div>
  );
}

/** "–" between the two inputs of a date range. */
export function ToolbarRangeSeparator() {
  return (
    <span aria-hidden className="flex-none! text-subtle-foreground">
      –
    </span>
  );
}

/** Text input with a leading search icon. Accepts every <input> prop (name, defaultValue, ...). */
export function SearchInput({
  className,
  wrapperClassName,
  ...props
}: React.ComponentProps<"input"> & { wrapperClassName?: string }) {
  return (
    <div data-toolbar="full" className={cn("relative w-full sm:w-64", wrapperClassName)}>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle-foreground" />
      <Input type="search" className={cn("pl-8", className)} {...props} />
    </div>
  );
}
