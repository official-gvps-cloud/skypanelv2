/**
 * Support Tickets — layout route for the customer `/support` surface.
 *
 * Renders the shared header (workspace/table views only) and owns the
 * create-ticket dialog. Ticket detail hides the layout header and folds
 * Back + toggle + New ticket into one bar. The dialog action is also
 * exposed through outlet context so child toolbars can open it.
 * Child routes render into `<Outlet />`:
 *   - `/support`            → workspace (master/detail split)
 *   - `/support/table`      → sortable table view
 *   - `/support/:ticketId`  → full-screen ticket detail
 *
 * Legacy deep-link query params (`?ticketId=`, `?create=1`, `?subject=`…)
 * are preserved by redirecting to the new routes/triggering the dialog.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";
import { supportTicketKeys } from "@/hooks/useSupportTickets";
import {
  useHostingServices,
  useHostingStatus,
  useVpsProductStatus,
} from "@/hooks/useHosting";
import { usePlatformServers, usePlatformStatus } from "@/hooks/usePlatform";
import { toast } from "@/lib/toast";
import { SupportTicket } from "@/types/support";
import { SupportHeader } from "@/components/support/SupportHeader";
import {
  CreateTicketDialog,
  CreateTicketData,
} from "@/components/support/shared/CreateTicketDialog";

const Support: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: vpsProductStatus } = useVpsProductStatus();
  const vpsEnabled = vpsProductStatus?.enabled === true;
  const { data: hostingProductStatus } = useHostingStatus();
  const hostingEnabled = hostingProductStatus?.enabled === true;

  // Hosting subscriptions for the create dialog's service-context step. The
  // hook is react-query cached and already gated on the hosting_view
  // permission server-side, so a member without it simply gets nothing to pick.
  const { data: hostingServicesData } = useHostingServices();
  const hostingServices = useMemo(
    () =>
      hostingEnabled
        ? (hostingServicesData?.services ?? []).map((s: any) => ({
            id: String(s.id),
            domain: String(s.domain ?? ""),
            plan_name: s.plan_name ?? null,
            status: s.status ?? null,
          }))
        : [],
    [hostingEnabled, hostingServicesData],
  );
  const { data: platformStatus } = usePlatformStatus();
  const platformEnabled = platformStatus?.enabled === true;
  const { data: platformServersData } = usePlatformServers();
  const platformServers = useMemo(
    () =>
      platformEnabled
        ? (platformServersData?.servers ?? [])
            .filter((s: any) => s.status !== "destroyed")
            .map((s: any) => ({
              id: String(s.id),
              label: String(s.label ?? "App server"),
              hostname: s.rdns_hostname ?? s.hostname ?? null,
            }))
        : [],
    [platformEnabled, platformServersData],
  );

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const openCreateTicket = useCallback(() => setIsCreateModalOpen(true), []);
  const [prefilledTicket, setPrefilledTicket] = useState<{
    subject?: string;
    description?: string;
    category?: string;
  }>();
  const [vpsInstances, setVpsInstances] = useState<
    Array<{ id: string; label: string }>
  >([]);

  // ---------------------------------------------------------------------------
  // Legacy deep-link handling: redirect `?ticketId=` / `?create=1` / prefill
  // params to the new route-based model. Runs once on mount per param set.
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    const ticketId = searchParams.get("ticketId");
    const create = searchParams.get("create") === "1";
    const subject = searchParams.get("subject");
    const description = searchParams.get("description");
    const category = searchParams.get("category");

    let consumed = false;
    const next = new URLSearchParams(searchParams);

    if (ticketId && ticketId.trim()) {
      // Drop the param and navigate to the dedicated full-screen route.
      next.delete("ticketId");
      consumed = true;
      navigate(
        { pathname: `/support/${ticketId}`, search: next.toString() },
        { replace: true },
      );
    } else if (create || (subject && subject.trim())) {
      next.delete("create");
      next.delete("subject");
      next.delete("description");
      next.delete("category");
      consumed = true;
      setPrefilledTicket({
        subject: subject || "",
        description: description || "",
        category: category || "general",
      });
      setIsCreateModalOpen(true);
      navigate(
        { pathname: "/support", search: next.toString() },
        { replace: true },
      );
    }

    if (!consumed) {
      // Nothing to redirect — clear any stale prefill.
      setPrefilledTicket(undefined);
    }
  }, [location.search, navigate]);

  // Lazy-fetch VPS instances for the create dialog's service-context step.
  useEffect(() => {
    if (!isCreateModalOpen || !vpsEnabled) return;
    let cancelled = false;
    apiClient
      .get<{ instances: Array<{ id: string; label: string }> }>("/vps")
      .then((data) => {
        if (!cancelled && data.instances) {
          setVpsInstances(
            data.instances.map((i) => ({ id: i.id, label: i.label })),
          );
        }
      })
      .catch(() => {
        /* non-critical: create flow works without the VPS picker */
      });
    return () => {
      cancelled = true;
    };
  }, [isCreateModalOpen, vpsEnabled]);

  const handleCreateTicket = useCallback(
    async (data: CreateTicketData) => {
      const payload: Record<string, unknown> = {
        subject: data.subject.trim(),
        message: data.description.trim(),
        priority: data.priority,
        category: data.category,
      };
      const vpsId = data.vpsId?.trim();
      if (vpsId) payload.vpsId = vpsId;
      const hostingSubscriptionId = data.hostingSubscriptionId?.trim();
      if (hostingSubscriptionId) {
        payload.hostingSubscriptionId = hostingSubscriptionId;
      }
      const platformServerId = data.platformServerId?.trim();
      if (platformServerId) {
        payload.platformServerId = platformServerId;
      }
      const departmentId = data.departmentId?.trim();
      if (departmentId) payload.departmentId = departmentId;

      const work = apiClient.post<{ ticket?: SupportTicket; error?: string }>(
        "/support/tickets",
        payload,
      );
      toast.promise(work, {
        loading: "Creating support ticket…",
        success: "Support ticket created",
        error: (e: any) => e?.message || "Failed to create support ticket",
      });
      const res = await work;
      setIsCreateModalOpen(false);
      setPrefilledTicket(undefined);
      // Invalidate every customer list rather than refetching one filter
      // combination -- each view holds its own filtered cache entry.
      await queryClient.invalidateQueries({
        queryKey: supportTicketKeys.userLists(),
      });
      // Land the customer on the new ticket's full-screen view.
      if (res.ticket?.id) {
        navigate(`/support/${res.ticket.id}`);
      }
    },
    [navigate, queryClient],
  );

  const memoizedPrefill = useMemo(
    () =>
      prefilledTicket
        ? {
            subject: prefilledTicket.subject,
            description: prefilledTicket.description,
            category: prefilledTicket.category,
          }
        : undefined,
    [prefilledTicket],
  );

  // Ticket detail owns a unified top bar (Back + view toggle + actions).
  // Hide the layout header there so we don't stack two h-14 border-b rows.
  const isTicketDetail =
    location.pathname.startsWith("/support/") &&
    !location.pathname.startsWith("/support/table");

  return (
    <div className="flex h-full min-h-0 flex-col">
      {!isTicketDetail && <SupportHeader onNewTicket={openCreateTicket} />}
      <div className="min-h-0 flex-1 overflow-hidden">
        <Outlet context={{ onNewTicket: openCreateTicket }} />
      </div>

      <CreateTicketDialog
        open={isCreateModalOpen}
        onOpenChange={setIsCreateModalOpen}
        onSubmit={handleCreateTicket}
        vpsInstances={vpsInstances}
        vpsEnabled={vpsEnabled}
        hostingServices={hostingServices}
        hostingEnabled={hostingEnabled}
        platformServers={platformServers}
        platformEnabled={platformEnabled}
        prefilled={memoizedPrefill}
      />
    </div>
  );
};

export default Support;
