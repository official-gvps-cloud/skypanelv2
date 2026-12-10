import { AdminPage } from "@/components/admin/AdminPage";
import { AnnouncementsManager } from "@/components/admin/AnnouncementsManager";

/** `/admin/comms/announcements` — platform banners and scheduled notices. */
export function AdminAnnouncementsSection() {
  return (
    <AdminPage description="Create and schedule platform announcements shown to customers.">
      <AnnouncementsManager />
    </AdminPage>
  );
}

export default AdminAnnouncementsSection;
