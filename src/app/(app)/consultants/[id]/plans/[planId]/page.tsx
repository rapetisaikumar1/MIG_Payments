import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageHeader } from "@/components/page-header";
import { PlanEditor } from "@/components/plan-editor";
import { getPlan } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { loadEarly, requirePageUser } from "@/lib/session";

export const metadata = { title: "Edit schedule" };

export default async function EditPlanPage({
  params,
}: {
  params: Promise<{ id: string; planId: string }>;
}) {
  const { id, planId } = await params;
  // Loaded alongside the session check; used only once the check has passed.
  const planLoad = loadEarly(getPlan(planId));
  const user = await requirePageUser();
  if (!can(user, "plan:edit")) redirect("/consultants");
  const data = await planLoad;
  if (!data || data.consultant.id !== id) notFound();
  return (
    <div>
      <PageHeader
        eyebrow={
          <Breadcrumbs
            items={[
              { label: "Consultants", href: "/consultants" },
              { label: data.consultant.name, href: `/consultants/${id}` },
            ]}
          />
        }
        title={
          <>
            {data.plan.label}
            <Badge variant="outline">{data.plan.currency}</Badge>
          </>
        }
        actions={
          <Link href={`/consultants/${id}`} className={buttonVariants({ variant: "outline" })}>
            Back to consultant
          </Link>
        }
      />
      <PlanEditor
        planId={data.plan.id}
        consultantId={id}
        currency={data.plan.currency}
        canDelete={can(user, "plan:delete")}
        initial={{
          label: data.plan.label,
          notes: data.plan.notes,
          status: data.plan.status,
          rows: data.plan.instalments.map((row) => ({
            id: row.id,
            dueDate: row.dueDate,
            amountDueCents: row.amountDueCents,
            amountReceivedCents: row.amountReceivedCents,
          })),
        }}
      />
    </div>
  );
}
