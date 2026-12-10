import { AdminPage } from "@/components/admin/AdminPage";
import { EnhanceIntegrationCard } from "@/components/admin/EnhanceIntegrationCard";

/** `/admin/hosting` — Enhance control-panel connection. */
export function AdminEnhanceHostingSection() {
  return (
    <AdminPage description="Connect and monitor the Enhance shared-hosting control panel.">
      <EnhanceIntegrationCard />
    </AdminPage>
  );
}

export default AdminEnhanceHostingSection;
