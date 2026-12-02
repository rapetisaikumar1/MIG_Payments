import { cn } from "cn";

/**
 * Top of every page: [breadcrumb] / [title + meta ........ actions] / [one-line description].
 * - `eyebrow`: use ONLY for a <Breadcrumbs> trail on nested pages. Don't pass category labels
 *   ("Administration", "Profiles"); it renders as a small muted line above the title.
 * - `title`: 20px/600. May include a trailing Badge (e.g. currency) — it is vertically centred.
 * - `meta`: optional inline facts under the title (e.g. "Last changed 2h ago"), 13px muted.
 * - `description`: optional single sentence, only when it adds information.
 * - `actions`: right-aligned on desktop, wrap under the title on phones. One primary Button max.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  meta,
  actions,
  className,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header data-slot="page-header" className={cn("mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6", className)}>
      <div className="min-w-0">
        {eyebrow ? <div className="mb-1 truncate text-[13px] leading-5 text-muted-foreground">{eyebrow}</div> : null}
        <h1 className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 text-xl leading-7 font-semibold tracking-[-0.012em] text-foreground">
          {title}
        </h1>
        {meta ? (
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] leading-5 text-muted-foreground">{meta}</div>
        ) : null}
        {description ? <p className="mt-0.5 max-w-3xl text-[13px] leading-5 text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? (
        <div className={cn("flex shrink-0 flex-wrap items-center gap-2", eyebrow ? "sm:mt-6" : null)}>{actions}</div>
      ) : null}
    </header>
  );
}

/**
 * Heading for a section inside a page (e.g. "Needs attention", "Payment plans"):
 * 14px/600 title, optional 13px muted description, right-aligned actions/links.
 * Sections are separated by `mt-8` (32px) and need no card around them.
 */
export function SectionHeader({
  title,
  description,
  actions,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div data-slot="section-header" className={cn("mb-2.5 flex flex-wrap items-end justify-between gap-x-4 gap-y-1.5", className)}>
      <div className="min-w-0 flex-[1_1_12rem]">
        <h2 className="flex items-center gap-2 text-sm leading-6 font-semibold text-foreground">{title}</h2>
        {description ? <p className="text-[13px] leading-5 text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2 text-[13px]">{actions}</div> : null}
    </div>
  );
}
