import * as React from "react"
import { ChevronDownIcon } from "lucide-react"
import { cn } from "cn"
import { controlClasses } from "@/components/ui/input"

/**
 * Styled native <select>. Use it in server-rendered GET filter forms and
 * anywhere a plain form value is enough. Same height/border/focus as Input (32px; `size="sm"` 28px).
 * `className` styles the wrapper (set widths there); `selectClassName` the element.
 */
function NativeSelect({
  className,
  selectClassName,
  size = "default",
  children,
  ...props
}: Omit<React.ComponentProps<"select">, "size"> & {
  size?: "sm" | "default"
  selectClassName?: string
}) {
  return (
    <div data-slot="native-select-wrapper" className={cn("relative inline-flex w-fit min-w-0", className)}>
      <select
        data-slot="native-select"
        data-size={size}
        className={cn(
          controlClasses,
          "cursor-pointer appearance-none pr-8 pl-2.5 data-[size=default]:h-8 data-[size=default]:max-sm:h-9 data-[size=sm]:h-7 data-[size=sm]:text-[13px] max-sm:text-base",
          selectClassName
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDownIcon
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-subtle-foreground"
      />
    </div>
  )
}

export { NativeSelect }
