import { AdminPage } from "@/components/admin/AdminPage";
import { DiscordWebhooksManager } from "@/components/admin/DiscordWebhooksManager";

/** `/admin/comms/discord` — Discord notification webhooks. */
export function AdminDiscordWebhooksSection() {
  return (
    <AdminPage description="Configure Discord webhooks for admin notifications.">
      <DiscordWebhooksManager />
    </AdminPage>
  );
}

export default AdminDiscordWebhooksSection;
