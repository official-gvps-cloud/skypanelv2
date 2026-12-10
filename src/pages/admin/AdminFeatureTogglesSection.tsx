import { AdminPage } from "@/components/admin/AdminPage";
import { FeatureTogglesPanel } from "@/components/admin/FeatureTogglesPanel";

/** `/admin/catalog/product-availability` — product feature gates. */
export function AdminFeatureTogglesSection() {
  return (
    <AdminPage description="Turn product surfaces on or off for customers without a deploy.">
      <FeatureTogglesPanel />
    </AdminPage>
  );
}

export default AdminFeatureTogglesSection;
