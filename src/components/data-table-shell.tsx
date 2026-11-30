import { Search } from "lucide-react";
import { cn } from "cn";
import { Input } from "@/components/ui/input";

/**
 * Card container for tables. Layout (each slot optional):
 *   [title / description ............ actions]
 *   [toolbar: search + filters .............]
 *   [children: <Table> or a raw <table>, scrolls horizontally inside]
 *   [footer: pagination / totals ...........]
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
    <section
      data-slot="data-table-shell"
      className={cn("min-w-0 overflow-hidden rounded-lg border border-border bg-card shadow-xs", className)}
    >
      {title || actions ? (
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-3">
          <div className="min-w-0">
            {title ? <h2 className="text-[15px] leading-snug font-semibold tracking-[-0.01em] text-foreground">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {toolbar ? <div className="border-b border-border px-4 py-3">{toolbar}</div> : null}
      <div className="w-full overflow-x-auto">{children}</div>
      {footer ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/40 px-4 py-2.5 text-[13px] text-muted-foreground">
          {footer}
        </div>
      ) : null}
    </section>
  );
}

/**
 * Row of filter controls. For a GET filter form use the classes directly:
 *   <form className={toolbarClasses}> <SearchInput name="q" /> <NativeSelect name="status">…</NativeSelect> </form>
 */
export const toolbarClasses = "flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center";

export function DataTableToolbar({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn(toolbarClasses, className)}>{children}</div>;
}

/** Text input with a leading search icon. Accepts every <input> prop (name, defaultValue, ...). */
export function SearchInput({
  className,
  wrapperClassName,
  ...props
}: React.ComponentProps<"input"> & { wrapperClassName?: string }) {
  return (
    <div className={cn("relative w-full sm:w-72", wrapperClassName)}>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground" />
      <Input type="search" className={cn("pl-9", className)} {...props} />
    </div>
  );
}
