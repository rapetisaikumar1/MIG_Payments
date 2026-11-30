import { Avatar, AvatarFallback } from "@/components/ui/avatar";

/** Initials avatar for a consultant. Safe to render from server components (initials are computed here). */
export function ConsultantAvatar({
  name,
  size = "default",
  className,
}: {
  name: string;
  size?: "sm" | "default" | "lg";
  className?: string;
}) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("") || "?";
  return (
    <Avatar size={size} className={className} aria-hidden>
      <AvatarFallback>{initials}</AvatarFallback>
    </Avatar>
  );
}
