import { AdminPage } from "@/components/admin/AdminPage";
import { SecurityControls } from "@/components/admin/SecurityControls";

/** `/admin/system/security` — rate limits, fraud; `?tab=` (+ legacy `secTab`). */
export function AdminSecuritySection() {
  return (
    <AdminPage description="Rate limits, FraudLabsPro, 2FA enforcement, admin IP lockdown, and panel backups.">
      <SecurityControls />
    </AdminPage>
  );
}

export default AdminSecuritySection;
