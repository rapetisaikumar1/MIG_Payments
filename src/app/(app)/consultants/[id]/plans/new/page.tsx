import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { PlanBuilder } from "@/components/plan-builder";
import { addMonthsISO, todayISO } from "@/lib/dates";
import { getConsultant } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { getSession } from "@/lib/session";

export const metadata = { title: "New payment plan" };

export default async function NewPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  if (!user || !can(user.role, "plan:create")) redirect("/consultants");
  const { id } = await params;
  const consultant = await getConsultant(id);
  if (!consultant) notFound();
  const suggested = addMonthsISO(`${todayISO().slice(0, 7)}-01`, 1);
  return (
    <div>
      <PageHeader
        eyebrow={consultant.name}
        title="New payment plan"
        description={`Build an even monthly schedule in ${consultant.currency}, then adjust any row. The remainder of a split goes on the last instalment.`}
      />
      <PlanBuilder
        consultantId={consultant.id}
        consultantName={consultant.name}
        currency={consultant.currency}
        suggestedDate={suggested}
      />
    </div>
  );
}
