import { AdminPage } from "@/components/admin/AdminPage";
import { StaffSessionsManager } from "@/components/admin/StaffSessionsManager";

/** `/admin/system/staff-sessions` — live staff presence, devices, and impersonations. */
export function AdminStaffSessionsSection() {
  return (
    <AdminPage description="Who is signed in right now — active staff sessions, devices, IPs, and ongoing impersonations.">
      <StaffSessionsManager />
    </AdminPage>
  );
}

export default AdminStaffSessionsSection;
