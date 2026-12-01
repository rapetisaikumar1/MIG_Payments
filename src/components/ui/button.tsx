import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

/**
 * Buttons. Heights: default 32px (36px on phones for touch), sm 28px, xs 24px, lg 36px.
 * Border colour lives in each variant (not the base) so `buttonVariants()` on a <Link>,
 * which is not run through `cn`, still gets the right border.
 * Variants:
 *   default             solid accent; one primary action per view
 *   outline             white + border; every secondary action
 *   ghost               no chrome; icon buttons, tertiary actions in rows/menus
 *   secondary           quiet gray fill; rare (segmented/toggle-like actions)
 *   destructive         solid red; ONLY the confirm button inside a destructive dialog
 *   destructive-outline red text on white; "Delete", "Reject", "Deactivate" triggers
 *   success             solid green; reserved for "Confirm payment"
 *   link                inline text link in accent colour
 */
const buttonVariants = cva(
  "group/button inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md border bg-clip-padding text-[13px] leading-none font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow] outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-primary text-primary-foreground hover:bg-[color-mix(in_srgb,var(--primary),black_10%)] active:bg-[color-mix(in_srgb,var(--primary),black_16%)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring",
        outline:
          "border-input bg-card text-foreground hover:bg-muted aria-expanded:bg-muted [&_svg:not([class*='text-'])]:text-muted-foreground",
        secondary:
          "border-transparent bg-secondary text-secondary-foreground hover:bg-[color-mix(in_srgb,var(--secondary),var(--foreground)_6%)] aria-expanded:bg-[color-mix(in_srgb,var(--secondary),var(--foreground)_6%)]",
        ghost:
          "border-transparent text-foreground hover:bg-muted aria-expanded:bg-muted [&_svg:not([class*='text-'])]:text-muted-foreground hover:[&_svg:not([class*='text-'])]:text-foreground",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground hover:bg-[color-mix(in_srgb,var(--destructive),black_10%)] focus-visible:border-destructive focus-visible:ring-destructive/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-destructive",
        "destructive-outline":
          "border-input bg-card text-destructive hover:border-destructive/40 hover:bg-danger-soft focus-visible:border-destructive focus-visible:ring-destructive/20",
        success:
          "border-transparent bg-success text-success-foreground hover:bg-[color-mix(in_srgb,var(--success),black_10%)] focus-visible:border-success focus-visible:ring-success/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-success",
        link: "h-auto! border-0 border-transparent px-0! text-primary underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-8 gap-1.5 px-3 max-sm:h-9 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5 has-[>svg:first-child]:pl-2.5",
        xs: "h-6 gap-1 rounded-sm px-2 text-xs has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-7 gap-1.5 px-2.5 text-[13px] has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 has-[>svg:first-child]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-2 px-3.5 text-sm has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        icon: "size-8 max-sm:size-9",
        "icon-xs": "size-6 rounded-sm [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-7 [&_svg:not([class*='size-'])]:size-4",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
