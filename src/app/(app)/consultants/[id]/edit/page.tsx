import { notFound, redirect } from "next/navigation";
import { ConsultantForm } from "@/components/consultant-form";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageHeader } from "@/components/page-header";
import { getConsultant } from "@/lib/queries";
import { can } from "@/lib/permissions";
import { listActiveCurrencies } from "@/lib/services/currencies";
import { loadEarly, requirePageUser } from "@/lib/session";

export const metadata = { title: "Edit consultant" };

export default async function EditConsultantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Loaded alongside the session check; used only once the check has passed.
  const pageLoad = loadEarly(Promise.all([getConsultant(id), listActiveCurrencies()]));
  const user = await requirePageUser();
  if (!can(user, "consultant:edit")) redirect("/consultants");
  const [consultant, currencies] = await pageLoad;
  if (!consultant) notFound();
  return (
    <div>
      <PageHeader
        eyebrow={
          <Breadcrumbs
            items={[
              { label: "Consultants", href: "/consultants" },
              { label: consultant.name, href: `/consultants/${consultant.id}` },
              { label: "Profile" },
            ]}
          />
        }
        title={`Edit ${consultant.name}`}
      />
      <ConsultantForm
        mode="edit"
        currencyLocked={consultant.plans.length > 0}
        consultant={consultant}
        currencies={currencies}
      />
    </div>
  );
}
