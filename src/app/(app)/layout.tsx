import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { requirePageUser } from "@/lib/session";
import { readGoogleConfig } from "@/lib/google/config";
import { startScheduler } from "@/lib/google/scheduler";
import { prisma } from "@/lib/prisma";
import { ACCOUNT_PATH, can } from "@/lib/permissions";
import { PATHNAME_HEADER } from "@/lib/jwt";

export const dynamic = "force-dynamic";

export default async function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  startScheduler();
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
  const pendingVerification = can(user, "payment:verify")
    ? await prisma.instalment.count({
        where: { verificationStatus: "PENDING", waived: false, plan: { consultant: { archived: false } } },
      })
    : 0;
  return (
    <AppShell
      user={{ name: user.name, email: user.email, roleName: user.roleName, permissions: user.permissions }}
      syncLabel={syncLabel}
      pendingVerification={pendingVerification}
    >
      {children}
    </AppShell>
  );
}
