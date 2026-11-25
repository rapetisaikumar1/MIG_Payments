import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { PlanEditor } from "@/components/plan-editor";
import { getPlan } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { getSession } from "@/lib/session";

export const metadata = { title: "Edit schedule" };

export default async function EditPlanPage({
  params,
}: {
  params: Promise<{ id: string; planId: string }>;
}) {
  const user = await getSession();
  if (!user || !can(user.role, "plan:edit")) redirect("/consultants");
  const { id, planId } = await params;
  const data = await getPlan(planId);
  if (!data || data.consultant.id !== id) notFound();
  return (
    <div>
      <PageHeader
        eyebrow={data.consultant.name}
        title={data.plan.label}
        description="Adjust due dates and amounts. Accounts staff can record payments, but only managers change the schedule."
        actions={
          <Link href={`/consultants/${id}`} className="text-sm text-primary hover:underline">
            Back to consultant
          </Link>
        }
      />
      <PlanEditor
        planId={data.plan.id}
        currency={data.plan.currency}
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
