import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

/**
 * Small inline label. Tone variants (success, warning, danger, info, violet,
 * neutral) are soft-tinted pills with an inset ring; pass `dot` for a leading
 * 6px status dot. Use StatusBadge / VerificationBadge for instalment states.
 */
const badgeVariants = cva(
  "group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1.5 overflow-hidden rounded-full border border-transparent px-2 text-xs leading-none font-medium whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/25 has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary/90",
        secondary:
          "bg-secondary text-secondary-foreground ring-1 ring-foreground/8 ring-inset [a]:hover:bg-muted",
        destructive:
          "bg-danger-soft text-danger ring-1 ring-danger/20 ring-inset",
        outline:
          "border-border bg-card text-foreground [a]:hover:bg-muted",
        ghost: "hover:bg-muted",
        link: "text-primary underline-offset-4 hover:underline",
        success: "bg-success-soft text-success ring-1 ring-success/20 ring-inset",
        warning: "bg-warning-soft text-warning ring-1 ring-warning/25 ring-inset",
        danger: "bg-danger-soft text-danger ring-1 ring-danger/20 ring-inset",
        info: "bg-info-soft text-info ring-1 ring-info/20 ring-inset",
        violet: "bg-violet-soft text-violet ring-1 ring-violet/20 ring-inset",
        neutral: "bg-neutral-soft text-neutral ring-1 ring-neutral/15 ring-inset",
        primary: "bg-primary-soft text-primary ring-1 ring-primary/20 ring-inset",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

type BadgeProps = useRender.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & {
    /** Show a leading 6px dot in the badge's text colour (or `dotClassName`). */
    dot?: boolean
    dotClassName?: string
  }

function Badge({
  className,
  variant = "default",
  dot = false,
  dotClassName,
  render,
  children,
  ...props
}: BadgeProps) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant }), dot && "pl-1.5", className),
        children: dot ? (
          <>
            <span
              aria-hidden
              data-slot="badge-dot"
              className={cn("size-1.5 shrink-0 rounded-full bg-current", dotClassName)}
            />
            {children}
          </>
        ) : (
          children
        ),
      },
      props
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  })
}

export { Badge, badgeVariants }
