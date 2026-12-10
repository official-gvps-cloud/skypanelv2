import { AdminPage } from "@/components/admin/AdminPage";
import { SlackWebhooksManager } from "@/components/admin/SlackWebhooksManager";

/** `/admin/comms/slack` — Slack notification webhooks. */
export function AdminSlackWebhooksSection() {
  return (
    <AdminPage description="Configure Slack webhooks for admin notifications.">
      <SlackWebhooksManager />
    </AdminPage>
  );
}

export default AdminSlackWebhooksSection;
