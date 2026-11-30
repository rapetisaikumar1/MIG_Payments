import { redirect } from "next/navigation";
import { ConsultantForm } from "@/components/consultant-form";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageHeader } from "@/components/page-header";
import { can } from "@/lib/permissions";
import { requirePageUser } from "@/lib/session";

export const metadata = { title: "New consultant" };

export default async function NewConsultantPage() {
  const user = await requirePageUser();
  if (!can(user, "consultant:create")) redirect("/consultants");
  return (
    <div>
      <PageHeader
        eyebrow={<Breadcrumbs items={[{ label: "Consultants", href: "/consultants" }, { label: "New profile" }]} />}
        title="Add a consultant"
        description="Name, phone, email, and the currency they will repay in."
      />
      <ConsultantForm mode="create" />
    </div>
  );
}
