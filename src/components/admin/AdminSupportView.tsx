/**
 * /admin/support — slim orchestrator.
 *
 * Master-detail: when no ticket is selected, renders SupportInbox (Frame +
 * DataGrid triage). When a ticket is selected, renders TicketDetailView
 * full-screen (replaces the inbox; Back button returns). SSE on the open
 * ticket invalidates query keys so cache stays fresh. Macro manager stays a
 * separate dialog.
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { buildApiUrl } from "@/lib/api";
import { toast } from "@/lib/toast";
import {
  useAdminTicket,
  useAdminTickets,
  supportTicketKeys,
} from "@/hooks/useSupportTickets";
import type { SupportTicket } from "@/types/support";

import { SupportInbox } from "@/components/admin/SupportInbox";
import { TicketDetailView } from "@/components/support/TicketDetailSheet";
import { MacroManagerDialog } from "@/components/support/shared/MacroManagerDialog";

interface AdminSupportViewProps {
  /** Vestigial — auth is cookie-based. Kept for API compat with the section wrapper. */
  token?: string;
  pendingFocusTicketId?: string | null;
  onFocusTicketHandled?: () => void;
}

export const AdminSupportView: React.FC<AdminSupportViewProps> = ({
  pendingFocusTicketId,
  onFocusTicketHandled,
}) => {
  const queryClient = useQueryClient();

  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [macroManagerOpen, setMacroManagerOpen] = useState(false);
  const resolvedTicketIdRef = useRef<string | null>(null);

  // Keep at least one admin-list query mounted so the detail pane can resolve a
  // selected ticket from cache after mutations. Matches the inbox default
  // (active queue) so the warmup query shares the inbox's cache entry.
  const warmupQuery = useAdminTickets({
    status: "active",
    priority: "all",
    archived: false,
    sort: "due_by_asc",
    page: 1,
    limit: 25,
  });

  // Prefer list-cache rows (share mutations/SSE). When the ticket is not in any
  // admin list cache (closed deep-link, out-of-filter), fetch by id.
  const ticketFromListCache = React.useMemo<SupportTicket | null>(() => {
    if (!selectedTicketId) return null;
    const inWarmup = warmupQuery.data?.tickets?.find((t) => t.id === selectedTicketId);
    if (inWarmup) return inWarmup;
    const queries = queryClient.getQueriesData<{ tickets: SupportTicket[] }>({
      queryKey: supportTicketKeys.adminLists(),
    });
    for (const [, value] of queries) {
      const found = value?.tickets?.find((t) => t.id === selectedTicketId);
      if (found) return found;
    }
    return null;
  }, [selectedTicketId, queryClient, warmupQuery.data]);

  const needsDirectFetch = Boolean(selectedTicketId && !ticketFromListCache);
  const directTicketQuery = useAdminTicket(
    needsDirectFetch ? selectedTicketId : null,
  );

  const selectedTicket =
    ticketFromListCache ?? directTicketQuery.data ?? null;

  const selectedTicketIsResolved = selectedTicket?.id === selectedTicketId;

  // Track that the open ticket was successfully resolved at least once.
  // If a direct fetch 404s (deleted ticket), return to the inbox.
  useEffect(() => {
    if (!selectedTicketId) {
      resolvedTicketIdRef.current = null;
      return;
    }
    if (selectedTicketIsResolved) {
      resolvedTicketIdRef.current = selectedTicketId;
    }
  }, [selectedTicketId, selectedTicketIsResolved]);

  useEffect(() => {
    if (
      selectedTicketId &&
      needsDirectFetch &&
      directTicketQuery.isError &&
      resolvedTicketIdRef.current === selectedTicketId
    ) {
      resolvedTicketIdRef.current = null;
      setSelectedTicketId(null);
    }
  }, [selectedTicketId, needsDirectFetch, directTicketQuery.isError]);

  useEffect(() => {
    if (pendingFocusTicketId) {
      resolvedTicketIdRef.current = null;
      setSelectedTicketId(pendingFocusTicketId);
      onFocusTicketHandled?.();
    }
  }, [pendingFocusTicketId, onFocusTicketHandled]);

  useEffect(() => {
    if (!selectedTicketId || !selectedTicketIsResolved) return;

    let closed = false;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = () => {
      es = new EventSource(
        buildApiUrl(`/api/admin/tickets/${selectedTicketId}/stream`),
        { withCredentials: true },
      );

      es.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (
            data.type === "ticket_message" &&
            data.ticket_id === selectedTicketId
          ) {
            queryClient.invalidateQueries({
              queryKey: supportTicketKeys.replies(selectedTicketId, true),
            });
            if (!data.is_staff_reply) {
              toast.info("New customer reply received");
            }
          } else if (
            data.type === "ticket_status_change" &&
            data.ticket_id === selectedTicketId &&
            typeof data.new_status === "string"
          ) {
            queryClient.invalidateQueries({
              queryKey: supportTicketKeys.adminLists(),
            });
            queryClient.invalidateQueries({
              queryKey: supportTicketKeys.replies(selectedTicketId, true),
            });
            toast.info(
              `Ticket status updated to: ${data.new_status.replace("_", " ")}`,
            );
          }
        } catch {
          // Malformed payload — ignore.
        }
      };

      es.onerror = () => {
        es?.close();
        if (closed) return;
        attempt += 1;
        const delay = Math.min(30_000, 1000 * 2 ** attempt);
        reconnectTimer = setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      es?.close();
    };
  }, [selectedTicketId, selectedTicketIsResolved, queryClient]);

  const handleBack = useCallback(() => {
    resolvedTicketIdRef.current = null;
    setSelectedTicketId(null);
  }, []);

  const handleOpenTicket = useCallback((ticketId: string) => {
    resolvedTicketIdRef.current = null;
    setSelectedTicketId(ticketId);
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      {selectedTicketId && !selectedTicket && needsDirectFetch && directTicketQuery.isLoading ? (
        <div className="flex min-h-[12rem] items-center justify-center text-sm text-muted-foreground">
          Loading ticket…
        </div>
      ) : selectedTicket ? (
        <TicketDetailView ticket={selectedTicket} onBack={handleBack} />
      ) : (
        <SupportInbox
          onOpenTicket={handleOpenTicket}
          onManageMacros={() => setMacroManagerOpen(true)}
        />
      )}

      <MacroManagerDialog
        open={macroManagerOpen}
        onOpenChange={setMacroManagerOpen}
      />
    </div>
  );
};

export default AdminSupportView;
