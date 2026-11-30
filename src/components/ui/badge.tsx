import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

/**
 * Small inline label: 20px tall, 4px radius, 12px/500, soft fill, no border.
 * Tone variants (success, warning, danger, info, violet, neutral, primary) are
 * for states; `secondary`/`outline` for tags and counts.
 * Rule: badges never carry a status dot. The `dot` prop is accepted for
 * backwards compatibility and renders nothing.
 * Use StatusBadge / VerificationBadge for instalment and verification states.
 */
const badgeVariants = cva(
  "group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-sm border px-1.5 text-xs leading-none font-medium whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/25 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground [a]:hover:bg-primary/90",
        secondary: "border-transparent bg-secondary text-muted-foreground [a]:hover:bg-muted",
        destructive: "border-transparent bg-danger-soft text-danger",
        outline: "border-border bg-card text-muted-foreground [a]:hover:bg-muted",
        ghost: "border-transparent text-muted-foreground hover:bg-muted",
        link: "border-transparent text-primary underline-offset-4 hover:underline",
        success: "border-transparent bg-success-soft text-success",
        warning: "border-transparent bg-warning-soft text-warning",
        danger: "border-transparent bg-danger-soft text-danger",
        info: "border-transparent bg-info-soft text-info",
        violet: "border-transparent bg-violet-soft text-violet",
        neutral: "border-transparent bg-neutral-soft text-neutral",
        primary: "border-transparent bg-primary-soft text-primary",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

type BadgeProps = useRender.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & {
    /** Deprecated: badges no longer show a status dot. Kept so existing calls compile. */
    dot?: boolean
    /** Deprecated with `dot`. */
    dotClassName?: string
  }

function Badge({
  className,
  variant = "default",
  // Accepted for API compatibility; intentionally unused (no dots in badges).
  dot: _dot,
  dotClassName: _dotClassName,
  render,
  ...props
}: BadgeProps) {
  void _dot
  void _dotClassName
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant }), className),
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
