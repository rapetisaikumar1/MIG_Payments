import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

/**
 * Inline callout for page-level notices ("3 payments waiting for verification").
 * Put a lucide icon as the first child; it is coloured by the variant.
 */
const alertVariants = cva(
  "relative grid w-full grid-cols-[0_1fr] items-start gap-y-0.5 rounded-md border px-3 py-2.5 text-[13px] leading-5 has-[>svg]:grid-cols-[16px_1fr] has-[>svg]:gap-x-2.5 [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-border bg-muted/60 text-foreground [&>svg]:text-muted-foreground",
        info: "border-info/15 bg-info-soft text-foreground [&>svg]:text-info",
        success: "border-success/15 bg-success-soft text-foreground [&>svg]:text-success",
        warning: "border-warning/20 bg-warning-soft text-foreground [&>svg]:text-warning",
        danger: "border-danger/15 bg-danger-soft text-foreground [&>svg]:text-danger",
        violet: "border-violet/15 bg-violet-soft text-foreground [&>svg]:text-violet",
      },
    },
    defaultVariants: { variant: "default" },
  }
)

function Alert({
  className,
  variant,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div
      data-slot="alert"
      role="status"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  )
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-title"
      className={cn("col-start-2 font-medium text-foreground", className)}
      {...props}
    />
  )
}

function AlertDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-description"
      className={cn("col-start-2 text-[13px] leading-5 text-foreground/80 [&_a]:font-medium [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-2", className)}
      {...props}
    />
  )
}

/** Row of actions under the description (e.g. a small outline button or link). */
function AlertAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-action"
      className={cn("col-start-2 mt-2 flex flex-wrap items-center gap-2", className)}
      {...props}
    />
  )
}

export { Alert, AlertTitle, AlertDescription, AlertAction, alertVariants }
