"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Eye, EyeOff, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { passwordRules } from "@/components/users/password";
import { cn } from "cn";

async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

/** Icon button that copies `value` and briefly shows a check. */
export function CopyButton({
  value,
  label = "Copy",
  className,
  size = "icon-sm",
}: {
  value: string;
  label?: string;
  className?: string;
  size?: "icon-sm" | "sm";
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function onCopy() {
    if (await copyText(value)) {
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    } else {
      toast.error("Could not copy. Select the text and copy it manually.");
    }
  }

  const Icon = copied ? Check : Copy;
  if (size === "sm") {
    return (
      <Button type="button" variant="outline" size="sm" onClick={onCopy} className={className}>
        <Icon className={cn(copied && "text-success")} aria-hidden />
        {copied ? "Copied" : label}
      </Button>
    );
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={onCopy}
      className={cn("text-muted-foreground hover:text-foreground", className)}
      aria-label={copied ? "Copied" : label}
      title={copied ? "Copied" : label}
    >
      <Icon className={cn(copied && "text-success")} aria-hidden />
    </Button>
  );
}

/**
 * Password field with a show/hide toggle. `onGenerate` adds a "Generate" button
 * (and reveals the generated value); `copyable` adds a copy button.
 */
export function PasswordInput({
  value,
  onChange,
  onGenerate,
  copyable = false,
  className,
  ...props
}: Omit<React.ComponentProps<"input">, "value" | "onChange" | "type"> & {
  value: string;
  onChange: (value: string) => void;
  /** Called by the Generate button; the parent sets the new value. */
  onGenerate?: () => void;
  copyable?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const trailing = 1 + (copyable && value ? 1 : 0);
  return (
    <div className="flex min-w-0 gap-2">
      <div className="relative min-w-0 flex-1">
        <Input
          {...props}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={cn(visible && value && "font-mono text-[13px] max-sm:text-[15px]", trailing === 2 ? "pr-[4.5rem]" : "pr-10", className)}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
        />
        <div className="absolute inset-y-0 right-0.5 flex items-center">
          {copyable && value ? <CopyButton value={value} label="Copy password" /> : null}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-foreground"
            onClick={() => setVisible((current) => !current)}
            aria-label={visible ? "Hide password" : "Show password"}
            aria-pressed={visible}
            title={visible ? "Hide password" : "Show password"}
          >
            {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          </Button>
        </div>
      </div>
      {onGenerate ? (
        <Button
          type="button"
          variant="outline"
          className="max-sm:w-9 max-sm:px-0"
          title="Generate a strong password"
          onClick={() => {
            onGenerate();
            setVisible(true);
          }}
        >
          <RefreshCw aria-hidden />
          <span className="max-sm:sr-only">Generate</span>
        </Button>
      ) : null}
    </div>
  );
}

/** Live checklist of the password rules. */
export function PasswordRuleList({ value, id }: { value: string; id?: string }) {
  return (
    <ul id={id} className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Password requirements">
      {passwordRules(value).map((rule) => (
        <li
          key={rule.id}
          className={cn("inline-flex items-center gap-1", rule.met ? "text-success" : "text-muted-foreground")}
        >
          {rule.met ? <Check className="size-3.5" aria-hidden /> : <X className="size-3.5 text-subtle-foreground" aria-hidden />}
          {rule.label}
          <span className="sr-only">{rule.met ? "(met)" : "(not met)"}</span>
        </li>
      ))}
    </ul>
  );
}

/** Read-only box that shows a secret once, with a copy button. */
export function SecretReveal({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1.5">
      <p className="text-[13px] font-medium text-foreground">{label}</p>
      <div className="flex items-center gap-2 rounded-md border border-input bg-muted/60 py-1 pr-1 pl-3">
        <code className="min-w-0 flex-1 truncate font-mono text-sm tracking-wide text-foreground select-all" aria-label={label}>
          {value}
        </code>
        <CopyButton value={value} label="Copy" size="sm" />
      </div>
    </div>
  );
}
