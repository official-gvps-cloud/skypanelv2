import { AdminPage } from "@/components/admin/AdminPage";
import { AdminActivityLog } from "@/components/admin/AdminActivityLog";

/** `/admin/system/activity` — platform activity audit trail. */
export function AdminActivityLogSection() {
  return (
    <AdminPage description="Search and filter platform activity across users and organizations.">
      <AdminActivityLog />
    </AdminPage>
  );
}

export default AdminActivityLogSection;
