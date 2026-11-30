import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";

type RoleRef = { id: string; name: string; isSuperAdmin: boolean };

/** Role tag. Super Admin is highlighted (primary + shield, the one icon badge DESIGN.md allows). */
export function RoleBadge({ role, href }: { role: RoleRef; href?: string }) {
  const badge = role.isSuperAdmin ? (
    <Badge variant="primary">
      <ShieldCheck aria-hidden />
      {role.name}
    </Badge>
  ) : (
    <Badge variant="secondary">{role.name}</Badge>
  );
  if (!href) return badge;
  return (
    <Link href={href} className="inline-flex rounded-sm outline-none hover:opacity-80 focus-visible:ring-3 focus-visible:ring-ring/25">
      {badge}
    </Link>
  );
}

export function UserStatusBadge({ active }: { active: boolean }) {
  return active ? <Badge variant="success">Active</Badge> : <Badge variant="neutral">Inactive</Badge>;
}

export function MustChangePasswordBadge() {
  return (
    <Badge variant="warning" title="Must choose a new password at next sign-in">
      Must change password
    </Badge>
  );
}
