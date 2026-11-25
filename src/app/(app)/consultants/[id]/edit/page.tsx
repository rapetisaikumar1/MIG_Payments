import { notFound, redirect } from "next/navigation";
import { ConsultantForm } from "@/components/consultant-form";
import { PageHeader } from "@/components/page-header";
import { getConsultant } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { getSession } from "@/lib/session";

export const metadata = { title: "Edit consultant" };

export default async function EditConsultantPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  if (!user || !can(user.role, "consultant:edit")) redirect("/consultants");
  const { id } = await params;
  const consultant = await getConsultant(id);
  if (!consultant) notFound();
  return (
    <div>
      <PageHeader eyebrow="Profile" title={`Edit ${consultant.name}`} description="Contact details and repayment currency." />
      <ConsultantForm
        mode="edit"
        currencyLocked={consultant.plans.length > 0}
        consultant={consultant}
      />
    </div>
  );
}
