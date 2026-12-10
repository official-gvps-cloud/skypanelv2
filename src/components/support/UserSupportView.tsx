import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Plus,
  RotateCcw,
  Send,
  Ticket,
  Info,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { IconStack } from "@/components/shared/icon-stack";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { apiClient, buildApiUrl } from "@/lib/api";
import { useSubmitSatisfaction, useUserTickets } from "@/hooks/useSupportTickets";
import {
  SupportTicket,
  TicketMessage,
  TicketAttachment,
  TicketStatus,
} from "@/types/support";
import { TicketList } from "./shared/TicketList";
import { TicketDetailHeader } from "./shared/TicketDetailHeader";
import { MessageBubble } from "./shared/MessageBubble";
import { TicketSatisfactionCard } from "./shared/TicketSatisfactionCard";
import { DayDivider } from "./shared/DayDivider";
import {
  dayKey,
  dayLabel,
  isTerminalTicketStatus,
  TICKET_STATUS_META,
} from "./shared/constants";
import { CreateTicketDialog, CreateTicketData } from "./shared/CreateTicketDialog";
import { TicketInfoSidebar } from "./shared/TicketInfoSidebar";

import { useAuth } from "@/contexts/AuthContext";
import { useVpsProductStatus } from "@/hooks/useHosting";

interface PrefilledTicketData {
  subject?: string;
  description?: string;
  category?: string;
}

interface UserSupportViewProps {
  /** Vestigial — auth is cookie-based. Kept for API compat with the section wrapper. */
  token?: string;
  pendingFocusTicketId?: string | null;
  pendingCreateTicket?: boolean;
  onFocusTicketHandled?: () => void;
  onCreateTicketHandled?: () => void;
  prefilledTicket?: PrefilledTicketData;
  hideTicketListHeading?: boolean;
}

export const UserSupportView: React.FC<UserSupportViewProps> = ({
  pendingFocusTicketId,
  pendingCreateTicket = false,
  onFocusTicketHandled,
  onCreateTicketHandled,
  prefilledTicket,
  hideTicketListHeading,
}) => {
  const { user } = useAuth();
  const { data: vpsProductStatus } = useVpsProductStatus();
  const vpsEnabled = vpsProductStatus?.enabled === true;
  // Ticket list + loading come from the shared TanStack Query hook so the
  // customer view benefits from caching and auto-refresh-on-focus. Manual
  // refetches after create/reopen are handled via query invalidation.
  // `tickets` is memoized so the deep-link effect (which lists it as a dep)
  // doesn't re-run every render due to the `?? []` fallback creating a new
  // array reference.
  const ticketsQuery = useUserTickets();
  const csatMutation = useSubmitSatisfaction();
  const tickets = useMemo(
    () => ticketsQuery.data?.tickets ?? [],
    [ticketsQuery.data],
  );
  const loading = ticketsQuery.isLoading;
  const ticketsInitialized = ticketsQuery.isFetched;

  const [selectedTicket, setSelectedTicket] = useState<SupportTicket | null>(null);
  const [replyMessage, setReplyMessage] = useState("");
  const [reopenRequestMessage, setReopenRequestMessage] = useState("");
  const [requestingReopen, setRequestingReopen] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const ticketStatusRef = useRef<TicketStatus | undefined>(undefined);
  const createTicketHandledRef = useRef(false);

  const [vpsInstances, setVpsInstances] = useState<
    Array<{ id: string; label: string }>
  >([]);

  const fetchWalletBalance = useCallback(async () => {
    try {
      const data = await apiClient.get<{ balance: number; success: boolean }>("/payments/wallet/balance");
      if (data.success) {
        setWalletBalance(data.balance);
      }
    } catch {
      // Ignore wallet balance fetch failures because this is only a
      // non-critical background UI enhancement for the support view.
    }
  }, []);

  useEffect(() => {
    fetchWalletBalance();
  }, [fetchWalletBalance]);

  const fetchVpsInstances = useCallback(async () => {
    try {
      const data = await apiClient.get<{ instances: any[] }>("/vps");
      if (data.instances) {
        setVpsInstances(
          data.instances.map((i: any) => ({ id: i.id, label: i.label }))
        );
      }
    } catch {
      // Ignore errors when fetching VPS instances for ticket creation because
      // the create-ticket flow can still proceed without optional VPS options.
    }
  }, []);

  useEffect(() => {
    if (isCreateModalOpen && vpsEnabled) {
      fetchVpsInstances();
    }
  }, [isCreateModalOpen, vpsEnabled, fetchVpsInstances]);

  useEffect(() => {
    if (!pendingCreateTicket) {
      createTicketHandledRef.current = false;
      return;
    }

    if (createTicketHandledRef.current) {
      return;
    }

    createTicketHandledRef.current = true;
    setIsCreateModalOpen(true);
    onCreateTicketHandled?.();
  }, [pendingCreateTicket, onCreateTicketHandled]);

  const scrollToBottom = useCallback(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, []);

  const getTicketCreatorName = useCallback((ticket: SupportTicket) => {
    return ticket.creator?.displayName || ticket.creator?.email || ticket.created_by || "Unknown";
  }, []);

  const isCurrentUserTicketAuthor = useCallback(
    (ticket: SupportTicket) => Boolean(user?.id && ticket.created_by === user.id),
    [user?.id],
  );

  const getInitials = useCallback((value: string) => {
    const initials = value
      .split(" ")
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();

    return initials || "??";
  }, []);

  // Clear selected ticket when organization changes to prevent confusion
  useEffect(() => {
    setSelectedTicket(null);
  }, [user?.organizationId]);

  useEffect(() => {
    ticketStatusRef.current = selectedTicket?.status;
  }, [selectedTicket?.status]);

  useEffect(() => {
    setReplyMessage("");
    setReopenRequestMessage("");
  }, [selectedTicket?.id]);

  // Set up real-time updates for selected ticket, with exponential-backoff
  // reconnect (mirrors the admin SSE pattern in AdminSupportView). Auth is
  // cookie-based ({ withCredentials: true }), so `token` is not required here.
  useEffect(() => {
    if (!selectedTicket) return;

    let closed = false;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = () => {
      es = new EventSource(
        buildApiUrl(`/api/support/tickets/${selectedTicket.id}/stream`),
        { withCredentials: true }
      );
      eventSourceRef.current = es;

      es.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);

          // Guard against malformed/non-conforming payloads so a single bad
          // event can't throw and silently kill the real-time stream.
          if (
            data.type === "ticket_message" &&
            data.ticket_id === selectedTicket.id &&
            typeof data.message === "string"
          ) {
            const newMsg: TicketMessage = {
              id: data.message_id,
              ticket_id: data.ticket_id,
              sender_type: data.is_staff_reply ? "admin" : "user",
              sender_user_id: data.is_staff_reply ? undefined : data.sender_user_id,
              sender_name: data.is_staff_reply
                ? "Support Team"
                : (typeof data.sender_name === "string" ? data.sender_name : "Unknown"),
              message: data.message,
              created_at: data.created_at,
            };

            setSelectedTicket((prev) => {
              if (!prev || prev.id !== data.ticket_id) return prev;
              if (prev.messages.some((m) => m.id === newMsg.id)) return prev;

              const updated = {
                ...prev,
                messages: [...prev.messages, newMsg],
                has_staff_reply: prev.has_staff_reply || data.is_staff_reply,
              };

              if (data.is_staff_reply) {
                toast.info("New reply received");
              }

              return updated;
            });

            // Refresh the cached list so has_staff_reply stays in sync.
            void ticketsQuery.refetch();

            setTimeout(scrollToBottom, 100);
          }

          if (
            data.type === "ticket_status_change" &&
            data.ticket_id === selectedTicket.id &&
            typeof data.new_status === "string"
          ) {
            // Skip if we already have this status
            if (data.new_status === ticketStatusRef.current) return;

            setSelectedTicket((prev) =>
              prev ? { ...prev, status: data.new_status } : prev
            );
            // Refresh the cached list so the status pill updates.
            void ticketsQuery.refetch();
            toast.info(
              `Ticket status updated to: ${data.new_status.replace("_", " ")}`
            );
          }
        } catch (err) {
          // Avoid leaking parse errors / payloads to the customer's console in prod.
          if (import.meta.env.DEV) {
            console.error("Error parsing SSE message:", err);
          }
        }
      };

      es.onerror = () => {
        es?.close();
        if (closed) return;
        // A transient drop should not silently kill real-time replies.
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
      eventSourceRef.current = null;
    };
  }, [selectedTicket?.id, scrollToBottom]); // eslint-disable-line react-hooks/exhaustive-deps

  const openTicket = useCallback(
    async (ticket: SupportTicket) => {
      if (selectedTicket?.id !== ticket.id) {
        setSelectedTicket({ ...ticket, messages: [], attachments: [] });
      }

      try {
        const [data, attData] = await Promise.all([
          apiClient.get<{ replies: any[]; error?: string }>(`/support/tickets/${ticket.id}/replies`),
          apiClient.get<{ attachments: TicketAttachment[]; error?: string }>(`/support/tickets/${ticket.id}/attachments`).catch(() => ({ attachments: [] })),
        ]);

        const msgs: TicketMessage[] = (data.replies || []).map((m: any) => ({
          id: m.id,
          ticket_id: m.ticket_id,
          sender_type: m.sender_type,
          sender_user_id: m.sender_user_id,
          sender_name: m.sender_type === "admin"
            ? "Support Team"
            : (m.sender_name || "Unknown"),
          message: m.message,
          created_at: m.created_at,
        }));

        setSelectedTicket((prev) =>
          prev ? { ...prev, messages: msgs, attachments: attData.attachments || [] } : prev
        );
        setTimeout(scrollToBottom, 100);
      } catch (e: any) {
        toast.errorDescribed("Failed to load messages", e.message || "Unknown error");
      }
    },
    [scrollToBottom, selectedTicket?.id]
  );

  useEffect(() => {
    if (!pendingFocusTicketId) {
      return;
    }

    if (tickets.length === 0) {
      if (ticketsInitialized) {
        onFocusTicketHandled?.();
      }
      return;
    }

    const matchingTicket = tickets.find(
      (ticket) => ticket.id === pendingFocusTicketId
    );
    if (!matchingTicket) {
      onFocusTicketHandled?.();
      return;
    }

    void openTicket(matchingTicket);
    onFocusTicketHandled?.();
  }, [
    pendingFocusTicketId,
    tickets,
    openTicket,
    onFocusTicketHandled,
    ticketsInitialized,
  ]);

  const handleResolveTicket = useCallback(async () => {
    if (!selectedTicket) return;
    try {
      const work = apiClient.put<{ ticket: SupportTicket }>(
        `/support/tickets/${selectedTicket.id}/status`,
        { status: "resolved" }
      );
      toast.promise(work, {
        loading: "Marking ticket as resolved…",
        success: "Ticket marked as resolved",
        error: (e: any) => e?.message || "Failed to update ticket status",
      });
      const res = await work;
      if (res.ticket) {
        setSelectedTicket((prev) => (prev ? { ...prev, status: "resolved" } : prev));
      }
      await ticketsQuery.refetch();
    } catch (err) {
      console.error("Resolve ticket error:", err);
    }
  }, [selectedTicket, ticketsQuery]);

  const handleCloseTicket = useCallback(async () => {
    if (!selectedTicket) return;
    try {
      const work = apiClient.put<{ ticket: SupportTicket }>(
        `/support/tickets/${selectedTicket.id}/status`,
        { status: "closed" }
      );
      toast.promise(work, {
        loading: "Closing ticket…",
        success: "Ticket closed",
        error: (e: any) => e?.message || "Failed to close ticket",
      });
      const res = await work;
      if (res.ticket) {
        setSelectedTicket((prev) => (prev ? { ...prev, status: "closed" } : prev));
      }
      await ticketsQuery.refetch();
    } catch (err) {
      console.error("Close ticket error:", err);
    }
  }, [selectedTicket, ticketsQuery]);

  const sendReply = useCallback(async () => {
    if (!selectedTicket || !replyMessage.trim()) return;
    if (isTerminalTicketStatus(selectedTicket.status)) {
      toast.error("This ticket is closed. Request a reopen to continue.");
      return;
    }

    try {
      const work = apiClient.post<{ reply: any; error?: string }>(
        `/support/tickets/${selectedTicket.id}/replies`,
        { message: replyMessage.trim() }
      );
      toast.promise(work, {
        loading: "Sending reply…",
        success: "Reply sent",
        error: (e: any) => e?.message || "Failed to send reply",
      });
      const data = await work;

      setReplyMessage("");

      const newReply = data.reply;
      if (newReply) {
        const newMsg: TicketMessage = {
          id: newReply.id,
          ticket_id: newReply.ticket_id,
          sender_type: newReply.sender_type,
          sender_name: newReply.sender_name,
          message: newReply.message,
          created_at: newReply.created_at,
        };

        setSelectedTicket((prev) => {
          if (!prev || prev.id !== newReply.ticket_id) return prev;
          if (prev.messages.some(m => m.id === newMsg.id)) return prev;
          return {
            ...prev,
            messages: [...prev.messages, newMsg],
          };
        });
        setTimeout(scrollToBottom, 100);
      } else {
        await openTicket(selectedTicket);
      }
    } catch (error: any) {
      console.error("Failed to send reply:", error);
    }
  }, [selectedTicket, replyMessage, openTicket, scrollToBottom]);

  const requestReopen = useCallback(async () => {
    if (!selectedTicket) return;
    if (!isTerminalTicketStatus(selectedTicket.status)) {
      toast.error("Only resolved or closed tickets can be reopened.");
      return;
    }

    setRequestingReopen(true);
    try {
      const note = reopenRequestMessage.trim();
      const payload = note ? { message: note } : {};
      const work = apiClient.post<{ reply: any; error?: string }>(
        `/support/tickets/${selectedTicket.id}/reopen-request`,
        payload
      );
      toast.promise(work, {
        loading: "Requesting re-open…",
        success: "Re-open request sent to support staff",
        error: (e: any) => e?.message || "Failed to request reopen",
      });
      const data = await work;

      setReopenRequestMessage("");

      const newReply = data.reply;
      if (newReply) {
        const newMsg: TicketMessage = {
          id: newReply.id,
          ticket_id: newReply.ticket_id,
          sender_type: newReply.sender_type,
          sender_name: newReply.sender_name,
          message: newReply.message,
          created_at: newReply.created_at,
        };

        setSelectedTicket((prev) => {
          if (!prev || prev.id !== newReply.ticket_id) return prev;
          if (prev.messages.some(m => m.id === newMsg.id)) return prev;
          return {
            ...prev,
            status: "open",
            messages: [...prev.messages, newMsg]
          };
        });
        setTimeout(scrollToBottom, 100);
      } else {
        await openTicket(selectedTicket);
      }
      await ticketsQuery.refetch();
    } catch (error: any) {
      console.error("Failed to request reopen:", error);
    } finally {
      setRequestingReopen(false);
    }
  }, [
    selectedTicket,
    reopenRequestMessage,
    openTicket,
    ticketsQuery,
    scrollToBottom,
  ]);

  const submitCsat = async (score: number, comment?: string) => {
    if (!selectedTicket) return;
    try {
      const csat = await csatMutation.mutateAsync({
        ticketId: selectedTicket.id,
        score,
        comment,
      });
      setSelectedTicket((prev) =>
        prev
          ? {
              ...prev,
              csat_score: csat?.csat_score ?? score,
              csat_comment: comment ?? prev.csat_comment,
              csat_submitted_at:
                csat?.csat_submitted_at ?? new Date().toISOString(),
            }
          : prev,
      );
      toast.success("Thanks for the rating");
    } catch (e: any) {
      toast.errorDescribed("Rating failed", e.message || "Unknown error");
    }
  };

  const handleCreateTicket = async (data: CreateTicketData) => {
    try {
      const payload: Record<string, unknown> = {
        subject: data.subject.trim(),
        message: data.description.trim(),
        priority: data.priority,
        category: data.category,
      };
      const vpsId = data.vpsId?.trim();
      if (vpsId) {
        payload.vpsId = vpsId;
      }
      const departmentId = data.departmentId?.trim();
      if (departmentId) {
        payload.departmentId = departmentId;
      }
      const work = apiClient.post<{ ticket?: SupportTicket; error?: string }>("/support/tickets", payload);
      toast.promise(work, {
        loading: "Creating support ticket…",
        success: "Support ticket created",
        error: (e: any) => e?.message || "Failed to create support ticket",
      });
      await work;

      setIsCreateModalOpen(false);
      await ticketsQuery.refetch();
    } catch (error: any) {
      console.error("Failed to create support ticket:", error);
      throw error;
    }
  };

  return (
    <>
      {/* Fill the remaining workspace height (parent flex chain) instead of a
          guessed 100svh-10.5rem offset that ignored TerminalPanel + page title. */}
      <div className="flex h-full min-h-0 w-full overflow-hidden rounded-lg border border-border bg-background shadow-sm">
        {/* Sidebar - Ticket List */}
        <div
          className={cn(
            "flex min-w-0 shrink-0 flex-col border-r border-border bg-muted/10 transition-all duration-300 ease-in-out md:w-72 xl:w-80",
            selectedTicket ? "hidden md:flex" : "flex w-full",
          )}
        >
          <TicketList
            tickets={tickets}
            selectedTicketId={selectedTicket?.id || null}
            onSelectTicket={openTicket}
            onCreateTicket={() => setIsCreateModalOpen(true)}
            isLoading={loading}
            showCustomer={false}
            className="min-w-0"
            hideHeading={hideTicketListHeading}
          />
        </div>

        {/* Main Content - Ticket Detail */}
        <div
          className={cn(
            "flex min-w-0 flex-1 flex-col overflow-hidden bg-background transition-all duration-300 ease-in-out",
            !selectedTicket ? "hidden md:flex" : "flex",
          )}
        >
          {!selectedTicket ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center p-8 bg-muted/5">
              <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                <Ticket className="size-5 text-primary" />
              </IconStack>
              <div className="max-w-sm space-y-2">
                <h3 className="text-xl font-semibold tracking-tight">Select a ticket</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Choose a ticket from the list to view details and respond, or create a new one to get help.
                </p>
              </div>
              <Button onClick={() => setIsCreateModalOpen(true)} className="gap-2">
                <Plus className="h-4 w-4" />
                Create New Ticket
              </Button>
            </div>
          ) : (
            <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden">
              <div className="flex flex-col flex-1 min-w-0 min-h-0">
                {/* Ticket Header */}
                <TicketDetailHeader
                  ticket={selectedTicket}
                  onBack={() => setSelectedTicket(null)}
                  showCustomer={false}
                  onResolve={handleResolveTicket}
                  onClose={handleCloseTicket}
                >
                  <Button 
                    variant="outline" 
                    size="sm" 
                    className="lg:hidden w-full mb-2 border-dashed border-primary/20 text-primary hover:bg-primary/5" 
                    onClick={() => setIsInfoOpen(true)}
                  >
                    <Info className="mr-2 h-4 w-4" /> View Ticket Details & Balance
                  </Button>
                </TicketDetailHeader>

                {/* Messages */}
              <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-6 bg-muted/5">
                <div className="space-y-6 max-w-5xl mx-auto w-full px-4 md:px-8">
                  {/* Original Message */}
                  <div className="relative">
                    <div className="absolute inset-0 flex items-center" aria-hidden="true">
                      <div className="w-full border-t border-border"></div>
                    </div>
                    <div className="relative flex justify-center">
                      <span className="bg-background px-2 text-xs text-muted-foreground uppercase tracking-wider font-medium">
                        Original Request
                      </span>
                    </div>
                  </div>
                  
                  <div className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-4 max-w-3xl mx-auto w-full">
                    <div className="flex items-center gap-2 mb-3">
                      <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center text-primary font-medium text-xs">
                        {isCurrentUserTicketAuthor(selectedTicket)
                          ? "You"
                          : getInitials(getTicketCreatorName(selectedTicket))}
                      </div>
                      <div className="flex flex-col">
                        <span className="text-sm font-medium">
                          {isCurrentUserTicketAuthor(selectedTicket)
                            ? "You"
                            : getTicketCreatorName(selectedTicket)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {[
                            !isCurrentUserTicketAuthor(selectedTicket)
                              ? selectedTicket.creator?.email
                              : null,
                            selectedTicket.organization_name || selectedTicket.organization_slug,
                            new Date(selectedTicket.created_at).toLocaleString(),
                          ]
                            .filter(Boolean)
                            .join(" • ")}
                        </span>
                      </div>
                    </div>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                      {selectedTicket.description || selectedTicket.message}
                    </p>
                  </div>

                  {/* Replies */}
                  {selectedTicket.messages.length > 0 && (
                    <div className="space-y-6 pt-4 max-w-3xl mx-auto w-full">
                      {selectedTicket.messages.map((msg, i) => {
                        const prev =
                          i === 0
                            ? selectedTicket.created_at
                            : selectedTicket.messages[i - 1].created_at;
                        const showDivider = dayKey(msg.created_at) !== dayKey(prev);
                        return (
                          <React.Fragment key={msg.id}>
                            {showDivider && (
                              <DayDivider label={dayLabel(msg.created_at)} />
                            )}
                            <MessageBubble
                              message={msg}
                              isCurrentUser={
                                msg.sender_type === "user" &&
                                Boolean(user?.id && msg.sender_user_id === user.id)
                              }
                              attachments={selectedTicket.attachments}
                              ticketId={selectedTicket.id}
                            />
                          </React.Fragment>
                        );
                      })}
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>
              </div>

              {/* Reply Box */}
              <div className="border-t border-border bg-background p-4 md:p-6">
                <div className="max-w-3xl mx-auto w-full space-y-4">
                  {selectedTicket.status === "closed" && (
                    <TicketSatisfactionCard
                      ticket={selectedTicket}
                      onSubmit={submitCsat}
                      isSubmitting={csatMutation.isPending}
                    />
                  )}
                  {isTerminalTicketStatus(selectedTicket.status) ? (
                    <div className="rounded-lg border border-dashed border-border bg-muted/30 p-6 text-center space-y-4">
                      <p className="text-sm text-muted-foreground">
                        This ticket is{" "}
                        {TICKET_STATUS_META[selectedTicket.status].label.toLowerCase()}
                        . You can request to re-open it or create a new ticket.
                      </p>
                      
                      <div className="flex flex-col sm:flex-row gap-3 items-center justify-center max-w-xl mx-auto w-full">
                        <Textarea
                          rows={2}
                          value={reopenRequestMessage}
                          onChange={(e) => setReopenRequestMessage(e.target.value)}
                          placeholder="Optional reason for re-opening..."
                          className="resize-none flex-1 min-h-[80px]"
                        />
                        <div className="flex flex-col gap-2 w-full sm:w-auto">
                          <Button
                            onClick={requestReopen}
                            disabled={requestingReopen}
                            className="w-full whitespace-nowrap"
                          >
                            <RotateCcw className="mr-2 h-4 w-4" />
                            {requestingReopen ? "Requesting..." : "Re-open Ticket"}
                          </Button>
                          <Button
                            variant="outline"
                            onClick={() => setIsCreateModalOpen(true)}
                            className="w-full"
                          >
                            New Ticket
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="relative">
                        <Textarea
                          rows={4}
                          value={replyMessage}
                          onChange={(e) => setReplyMessage(e.target.value)}
                          placeholder="Type your reply here..."
                          className="resize-none pr-12 min-h-[100px] shadow-sm focus-visible:ring-primary/20"
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                              e.preventDefault();
                              sendReply();
                            }
                          }}
                        />
                        <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
                          <Button
                            size="sm"
                            onClick={sendReply}
                            disabled={!replyMessage.trim()}
                            className="h-8 w-8 p-0 rounded-full"
                            title="Send Reply (Ctrl+Enter)"
                          >
                            <Send className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                      <div className="flex justify-between items-center text-xs text-muted-foreground px-1">
                        <span>Paste logs as text — file uploads are not available</span>
                        <span>Press Ctrl+Enter to send</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              </div>
              <TicketInfoSidebar
                ticket={selectedTicket}
                walletBalance={walletBalance}
                showRequester={false}
                attachments={selectedTicket.attachments}
                className="hidden h-full min-h-0 shrink-0 lg:flex lg:w-[18rem] xl:w-80"
              />

              <Sheet open={isInfoOpen} onOpenChange={setIsInfoOpen}>
                <SheetContent side="right" className="p-0 sm:max-w-md w-full border-l border-border">
                  <SheetHeader className="px-6 py-4 border-b border-border">
                    <SheetTitle>Ticket Details</SheetTitle>
                  </SheetHeader>
                  <TicketInfoSidebar
                    ticket={selectedTicket}
                    walletBalance={walletBalance}
                    showRequester={false}
                    attachments={selectedTicket.attachments}
                    className="w-full border-none bg-background"
                  />
                </SheetContent>
              </Sheet>
            </div>
          )}
        </div>
      </div>

      <CreateTicketDialog
        open={isCreateModalOpen}
        onOpenChange={setIsCreateModalOpen}
        onSubmit={handleCreateTicket}
        vpsInstances={vpsInstances}
        vpsEnabled={vpsEnabled}
        prefilled={prefilledTicket ? {
          subject: prefilledTicket.subject,
          description: prefilledTicket.description,
          category: prefilledTicket.category,
        } : undefined}
      />
    </>
  );
};
