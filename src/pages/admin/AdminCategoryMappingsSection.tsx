import { AdminPage } from "@/components/admin/AdminPage";
import { CategoryMappingManager } from "@/components/admin/CategoryMappingManager";

/** `/admin/catalog/category-mappings` — VPS plan category branding. */
export function AdminCategoryMappingsSection() {
  return (
    <AdminPage description="Customize how VPS plan categories appear to customers with branded names and descriptions.">
      <CategoryMappingManager />
    </AdminPage>
  );
}

export default AdminCategoryMappingsSection;
