/**
 * `/admin/billing/reports` — period-over-period comparison of clients,
 * services, invoices/revenue, and support. Numbers come from GET /api/admin/reports.
 */
import { AdminPage } from "@/components/admin/AdminPage";
import { AdminReportsPanel } from "@/components/admin/AdminReportsPanel";

export function AdminReportsSection() {
  return (
    <AdminPage description="Period-over-period totals from live billing, customer, service, and ticket tables. Previous period is the same length immediately before the selected range (UTC calendar days).">
      <AdminReportsPanel />
    </AdminPage>
  );
}

export default AdminReportsSection;
