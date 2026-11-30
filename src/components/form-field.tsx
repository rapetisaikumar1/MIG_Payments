import { cn } from "cn";
import { Label } from "@/components/ui/label";

/**
 * Label + control + hint/error, stacked with consistent spacing.
 *   <FormField label="Email" htmlFor="email" hint="Used to sign in"><Input id="email" /></FormField>
 */
export function FormField({
  label,
  htmlFor,
  hint,
  error,
  optional,
  className,
  children,
}: {
  label: React.ReactNode;
  htmlFor?: string;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  optional?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div data-slot="form-field" className={cn("grid min-w-0 content-start gap-1.5", className)}>
      <Label htmlFor={htmlFor}>
        {label}
        {optional ? <span className="font-normal text-subtle-foreground">Optional</span> : null}
      </Label>
      {children}
      {error ? (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
