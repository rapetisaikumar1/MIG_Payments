import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageHeader } from "@/components/page-header";
import { PlanEditor } from "@/components/plan-editor";
import { getPlan } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { requirePageUser } from "@/lib/session";

export const metadata = { title: "Edit schedule" };

export default async function EditPlanPage({
  params,
}: {
  params: Promise<{ id: string; planId: string }>;
}) {
  const user = await requirePageUser();
  if (!can(user, "plan:edit")) redirect("/consultants");
  const { id, planId } = await params;
  const data = await getPlan(planId);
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
        title={data.plan.label}
        description="Adjust due dates and amounts. Accounts staff can record payments, but only managers change the schedule."
        actions={
          <Link href={`/consultants/${id}`} className={buttonVariants({ variant: "outline" })}>
            <ArrowLeft />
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
