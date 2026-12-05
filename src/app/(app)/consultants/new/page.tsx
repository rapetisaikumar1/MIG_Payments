import { redirect } from "next/navigation";
import { ConsultantForm } from "@/components/consultant-form";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageHeader } from "@/components/page-header";
import { can } from "@/lib/permissions";
import { listActiveCurrencies } from "@/lib/services/currencies";
import { loadEarly, requirePageUser } from "@/lib/session";

export const metadata = { title: "New consultant" };

export default async function NewConsultantPage() {
  // Loaded alongside the session check; used only once the check has passed.
  const currenciesLoad = loadEarly(listActiveCurrencies());
  const user = await requirePageUser();
  if (!can(user, "consultant:create")) redirect("/consultants");
  const currencies = await currenciesLoad;
  return (
    <div>
      <PageHeader
        eyebrow={<Breadcrumbs items={[{ label: "Consultants", href: "/consultants" }, { label: "New profile" }]} />}
        title="Add a consultant"
      />
      <ConsultantForm mode="create" currencies={currencies} />
    </div>
  );
}
