import * as React from "react"
import { cn } from "cn"

/** Placeholder block for loading states. Size it with h-/w- utilities. */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden
      className={cn("animate-pulse rounded-sm bg-[color-mix(in_srgb,var(--muted),var(--foreground)_6%)]", className)}
      {...props}
    />
  )
}

export { Skeleton }
