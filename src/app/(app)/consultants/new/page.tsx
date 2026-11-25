import { redirect } from "next/navigation";
import { ConsultantForm } from "@/components/consultant-form";
import { PageHeader } from "@/components/page-header";
import { can } from "@/lib/permissions";
import { getSession } from "@/lib/session";

export const metadata = { title: "New consultant" };

export default async function NewConsultantPage() {
  const user = await getSession();
  if (!user || !can(user.role, "consultant:create")) redirect("/consultants");
  return (
    <div>
      <PageHeader
        eyebrow="New profile"
        title="Add a consultant"
        description="Name, phone, email, and the currency they will repay in."
      />
      <ConsultantForm mode="create" />
    </div>
  );
}
