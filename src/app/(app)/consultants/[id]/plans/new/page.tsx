import { notFound, redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageHeader } from "@/components/page-header";
import { PlanBuilder } from "@/components/plan-builder";
import { addMonthsISO, todayISO } from "@/lib/dates";
import { getConsultant } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { loadEarly, requirePageUser } from "@/lib/session";

export const metadata = { title: "New payment plan" };

export default async function NewPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Loaded alongside the session check; used only once the check has passed.
  const consultantLoad = loadEarly(getConsultant(id));
  const user = await requirePageUser();
  if (!can(user, "plan:create")) redirect("/consultants");
  const consultant = await consultantLoad;
  if (!consultant) notFound();
  // Plans can't be added to an archived profile (the server refuses), so go back to it.
  if (consultant.archived) redirect(`/consultants/${consultant.id}`);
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
        title={
          <>
            New payment plan
            <Badge variant="outline">{consultant.currency}</Badge>
          </>
        }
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
