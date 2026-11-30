import * as React from "react"
import { cn } from "cn"
import { controlClasses } from "@/components/ui/input"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        controlClasses,
        "flex field-sizing-content min-h-20 px-3 py-2 leading-relaxed max-sm:text-base",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
