import Link from "next/link";
import { KeyRound, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";

type RoleRef = { id: string; name: string; isSuperAdmin: boolean };

/** Role pill. Super Admin is highlighted (primary + shield) so it stands out in lists. */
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
    <Link href={href} className="rounded-full outline-none hover:opacity-80 focus-visible:ring-3 focus-visible:ring-ring/25">
      {badge}
    </Link>
  );
}

export function UserStatusBadge({ active }: { active: boolean }) {
  return active ? (
    <Badge variant="success" dot>
      Active
    </Badge>
  ) : (
    <Badge variant="neutral" dot>
      Inactive
    </Badge>
  );
}

export function MustChangePasswordBadge() {
  return (
    <Badge variant="warning" title="Must choose a new password at next sign-in">
      <KeyRound aria-hidden />
      Must change password
    </Badge>
  );
}
