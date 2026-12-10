import { AdminPage } from "@/components/admin/AdminPage";
import { UserManagement } from "@/components/admin/UserManagement";

/** `/admin/customers/users` — platform user list, permissions, impersonation. */
export function AdminUsersSection() {
  return (
    <AdminPage description="Manage all users on the platform, edit permissions, and impersonate for support.">
      <UserManagement />
    </AdminPage>
  );
}

export default AdminUsersSection;
