import { cn } from "cn";

/**
 * Compact "nothing here" message: small centred text, no illustration.
 * Inside a DataTableShell / Card pass `bare` (no border). Standalone it gets a hairline box.
 * `icon` is accepted for compatibility and rendered as a small 16px muted glyph only when
 * standalone; inside tables the text stands alone.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  bare = false,
  className,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  bare?: boolean;
  className?: string;
}) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-center justify-center px-4 py-10 text-center",
        !bare && "rounded-lg border border-border bg-card",
        className,
      )}
    >
      {Icon && !bare ? <Icon aria-hidden className="mb-2 size-4 text-subtle-foreground" /> : null}
      <p className="text-[13px] leading-5 font-medium text-foreground">{title}</p>
      {description ? <p className="mt-0.5 max-w-sm text-[13px] leading-5 text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-3 flex flex-wrap items-center justify-center gap-2">{action}</div> : null}
    </div>
  );
}
