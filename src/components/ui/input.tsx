import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { cn } from "cn"

/**
 * Shared look for text-like controls (Input, NativeSelect, SelectTrigger, Textarea):
 * white, 1px input border, 6px radius, no shadow, accent border + 3px soft ring on focus.
 */
const controlClasses =
  "w-full min-w-0 rounded-md border border-input bg-card text-sm text-foreground transition-[color,border-color,box-shadow] outline-none placeholder:text-subtle-foreground hover:border-[color-mix(in_srgb,var(--input),var(--foreground)_14%)] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/15"

/** Text input. 32px tall (36px on phones, with 16px text so iOS doesn't zoom). */
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        controlClasses,
        "h-8 px-2.5 py-1 max-sm:h-9 max-sm:text-base file:mr-2 file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-[13px] file:font-medium file:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export { Input, controlClasses }
