import { AdminPage } from "@/components/admin/AdminPage";
import { VolumePricing } from "@/components/admin/billing/VolumePricing";

/** `/admin/catalog/volume-pricing` — block storage pricing. */
export function AdminVolumePricingSection() {
  return (
    <AdminPage description="Manage block storage pricing tiers and review all provisioned volumes in one place.">
      <VolumePricing />
    </AdminPage>
  );
}

export default AdminVolumePricingSection;
