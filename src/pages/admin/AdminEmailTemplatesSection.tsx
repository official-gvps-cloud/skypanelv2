import { AdminPage } from "@/components/admin/AdminPage";
import { EmailTemplatesManager } from "@/components/admin/email/EmailTemplatesManager";

/** `/admin/comms/email-templates` — transactional email templates. */
export function AdminEmailTemplatesSection() {
  return (
    <AdminPage description="Edit transactional email templates sent to customers.">
      <EmailTemplatesManager />
    </AdminPage>
  );
}

export default AdminEmailTemplatesSection;
