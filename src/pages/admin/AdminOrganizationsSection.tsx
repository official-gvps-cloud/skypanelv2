import { AdminPage } from "@/components/admin/AdminPage";
import { OrganizationManagement } from "@/components/admin/OrganizationManagement";

/** `/admin/customers/organizations` — org membership and wallet oversight. */
export function AdminOrganizationsSection() {
  return (
    <AdminPage description="Review organizations, membership, and billing ownership.">
      <OrganizationManagement />
    </AdminPage>
  );
}

export default AdminOrganizationsSection;
