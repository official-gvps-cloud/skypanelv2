import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

import { AdminPage } from "@/components/admin/AdminPage";
import { AdminSupportView } from "@/components/admin/AdminSupportView";
import { useAuth } from "@/contexts/AuthContext";

/** `/admin/support` — triage inbox; optional `?ticketId=` deep-link. */
export function AdminSupportSection() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const pendingFocusTicketId = searchParams.get("ticketId");

  const handleFocusTicketHandled = useCallback(() => {
    if (!searchParams.has("ticketId")) return;
    const next = new URLSearchParams(searchParams);
    next.delete("ticketId");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  return (
    <AdminPage
      fill
      description="Triage tickets by SLA urgency, status, and assignee. Open a row for the full conversation view."
    >
      <AdminSupportView
        token={user ? "session" : ""}
        pendingFocusTicketId={pendingFocusTicketId}
        onFocusTicketHandled={handleFocusTicketHandled}
      />
    </AdminPage>
  );
}

export default AdminSupportSection;
