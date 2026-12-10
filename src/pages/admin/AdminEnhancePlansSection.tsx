import { AdminPage } from "@/components/admin/AdminPage";
import { EnhancePlans } from "@/components/admin/EnhancePlans";

/** `/admin/hosting/plans` — Enhance plan sync and reseller pricing. */
export function AdminEnhancePlansSection() {
  return (
    <AdminPage description="Sync Enhance plans and apply reseller pricing overrides for shared hosting.">
      <EnhancePlans />
    </AdminPage>
  );
}

export default AdminEnhancePlansSection;
