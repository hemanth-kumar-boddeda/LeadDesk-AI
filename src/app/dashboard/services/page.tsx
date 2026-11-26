import { PageHeader, Panel } from "@/components/dashboard/ui";
import { ServicesEditor } from "@/components/dashboard/services-editor";
import { readDb } from "@/lib/server/db";

export default async function ServicesPage() {
  const { services } = await readDb();
  return (
    <>
      <PageHeader
        title="Services"
        subtitle="The AI only offers active services. Archived services stay on past bookings."
      />
      <Panel className="overflow-hidden">
        <ServicesEditor services={services} />
      </Panel>
    </>
  );
}
