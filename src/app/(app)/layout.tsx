import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getSession } from "@/lib/session";
import { readGoogleConfig } from "@/lib/google/config";
import { startScheduler } from "@/lib/google/scheduler";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  startScheduler();
  const user = await getSession();
  if (!user) redirect("/login");
  const google = readGoogleConfig();
  const syncLabel =
    google.status === "ready" && google.sheets
      ? "Sheets sync on"
      : google.status === "ready"
        ? "Sheets sync incomplete"
        : "Sheets sync off";
  const pendingVerification = can(user.role, "payment:verify")
    ? await prisma.instalment.count({
        where: { verificationStatus: "PENDING", waived: false, plan: { consultant: { archived: false } } },
      })
    : 0;
  return (
    <AppShell user={user} syncLabel={syncLabel} pendingVerification={pendingVerification}>
      {children}
    </AppShell>
  );
}
