import { AdminPage } from "@/components/admin/AdminPage";
import { SSHKeyManagement } from "@/components/admin/SSHKeyManagement";

/** `/admin/customers/ssh-keys` — customer SSH keys across orgs. */
export function AdminSshKeysSection() {
  return (
    <AdminPage description="Inspect and manage SSH keys uploaded by customers.">
      <SSHKeyManagement />
    </AdminPage>
  );
}

export default AdminSshKeysSection;
