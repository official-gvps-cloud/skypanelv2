import { AdminPage } from "@/components/admin/AdminPage";
import { UserHostingList } from "@/components/admin/UserHostingList";

/** `/admin/hosting/subscriptions` — customer hosting subscriptions. */
export function AdminEnhanceSubscriptionsSection() {
  return (
    <AdminPage description="Oversee customer hosting subscriptions, assignment health, and plan changes.">
      <UserHostingList />
    </AdminPage>
  );
}

export default AdminEnhanceSubscriptionsSection;
