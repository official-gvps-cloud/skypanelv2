import { AdminPage } from "@/components/admin/AdminPage";
import { TicketDepartmentManager } from "@/components/admin/TicketDepartmentManager";

/** `/admin/support/departments` — support queues customers can file into. */
export function AdminTicketDepartmentsSection() {
  return (
    <AdminPage description="Name the queues tickets can be filed into. Deleting a department leaves existing tickets unassigned.">
      <TicketDepartmentManager />
    </AdminPage>
  );
}

export default AdminTicketDepartmentsSection;
