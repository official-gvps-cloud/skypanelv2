import { AdminPage } from "@/components/admin/AdminPage";
import EgressCreditManager from "@/components/admin/EgressCreditManager";

/** `/admin/billing/egress-credits` — grant and revoke egress transfer credits. */
export function AdminEgressCreditsSection() {
  return (
    <AdminPage description="Grant and revoke prepaid egress transfer credits for organizations.">
      <EgressCreditManager />
    </AdminPage>
  );
}

export default AdminEgressCreditsSection;
