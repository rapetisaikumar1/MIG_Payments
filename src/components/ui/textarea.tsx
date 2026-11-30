import * as React from "react"
import { cn } from "cn"
import { controlClasses } from "@/components/ui/input"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        controlClasses,
        "flex field-sizing-content min-h-16 px-2.5 py-1.5 leading-5 max-sm:text-base",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
