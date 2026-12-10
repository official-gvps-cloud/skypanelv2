import { AdminPage } from "@/components/admin/AdminPage";
import MaintenanceManager from "@/components/admin/MaintenanceManager";

/** `/admin/system/maintenance` — public access and registration gates. */
export function AdminMaintenanceSection() {
  return (
    <AdminPage description="Control public access to the platform and manage registration settings.">
      <MaintenanceManager />
    </AdminPage>
  );
}

export default AdminMaintenanceSection;
