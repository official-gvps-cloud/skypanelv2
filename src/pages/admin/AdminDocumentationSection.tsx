import { AdminPage } from "@/components/admin/AdminPage";
import DocumentationManager from "@/components/admin/documentation/DocumentationManager";

/** `/admin/content/documentation` — docs categories and articles. */
export function AdminDocumentationSection() {
  return (
    <AdminPage description="Author and organize product documentation for customers.">
      <DocumentationManager />
    </AdminPage>
  );
}

export default AdminDocumentationSection;
