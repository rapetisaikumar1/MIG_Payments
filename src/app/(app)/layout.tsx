import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { loadEarly, requirePageUser } from "@/lib/session";
import { readGoogleConfig } from "@/lib/google/config";
import { startScheduler } from "@/lib/google/scheduler";
import { countPendingVerification } from "@/lib/queries";
import { ACCOUNT_PATH, can } from "@/lib/permissions";
import { PATHNAME_HEADER } from "@/lib/jwt";

export const dynamic = "force-dynamic";

export default async function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  startScheduler();
  // The sidebar badge count runs alongside the session check (one database round trip, not
  // two). It is only shown to users who may verify payments, as below.
  const pendingCount = loadEarly(countPendingVerification());
  // The account page itself must render while a password change is pending; every other
  // page is sent there first (pages re-check via requirePageUser on client navigation).
  const user = await requirePageUser({ allowPasswordChange: true });
  const pathname = (await headers()).get(PATHNAME_HEADER);
  if (user.mustChangePassword && pathname !== ACCOUNT_PATH) redirect(ACCOUNT_PATH);
  const google = readGoogleConfig();
  const syncLabel =
    google.status === "ready" && google.sheets
      ? "Sheets sync on"
      : google.status === "ready"
        ? "Sheets sync incomplete"
        : "Sheets sync off";
  // While a password change is pending every page bounces to the account page, so the
  // sidebar shows no nav items; the account menu (Change password / Sign out) still works.
  const navPermissions = user.mustChangePassword ? [] : user.permissions;
  const pendingVerification = navPermissions.length > 0 && can(user, "payment:verify")
    ? await pendingCount
    : 0;
  return (
    <AppShell
      user={{ name: user.name, email: user.email, roleName: user.roleName, permissions: navPermissions }}
      syncLabel={syncLabel}
      pendingVerification={pendingVerification}
    >
      {children}
    </AppShell>
  );
}
