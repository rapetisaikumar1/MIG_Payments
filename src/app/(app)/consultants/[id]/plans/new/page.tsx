import { notFound, redirect } from "next/navigation";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageHeader } from "@/components/page-header";
import { PlanBuilder } from "@/components/plan-builder";
import { addMonthsISO, todayISO } from "@/lib/dates";
import { getConsultant } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { requirePageUser } from "@/lib/session";

export const metadata = { title: "New payment plan" };

export default async function NewPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!can(user, "plan:create")) redirect("/consultants");
  const { id } = await params;
  const consultant = await getConsultant(id);
  if (!consultant) notFound();
  const suggested = addMonthsISO(`${todayISO().slice(0, 7)}-01`, 1);
  return (
    <div>
      <PageHeader
        eyebrow={
          <Breadcrumbs
            items={[
              { label: "Consultants", href: "/consultants" },
              { label: consultant.name, href: `/consultants/${consultant.id}` },
            ]}
          />
        }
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
