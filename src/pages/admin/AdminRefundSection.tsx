import { AdminPage } from "@/components/admin/AdminPage";
import { RefundList } from "@/components/admin/RefundList";

/** `/admin/billing/refunds` — wallet and payment refund queue. */
export function AdminRefundSection() {
  return (
    <AdminPage description="Review and process customer refund requests.">
      <RefundList />
    </AdminPage>
  );
}

export default AdminRefundSection;
