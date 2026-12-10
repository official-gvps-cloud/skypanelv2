import { AdminPage } from "@/components/admin/AdminPage";
import { ReservedIpPricing } from "@/components/admin/billing/ReservedIpPricing";

/** `/admin/catalog/reserved-ip-pricing` — reserved IPv4 pricing. */
export function AdminReservedIpPricingSection() {
  return (
    <AdminPage description="Set upstream base and markup for reserved public IPv4 addresses, and review inventory across organizations.">
      <ReservedIpPricing />
    </AdminPage>
  );
}

export default AdminReservedIpPricingSection;
