/**
 * SupportWorkspace — customer `/support` index route.
 *
 * Full-width master/detail split: left ticket list, center conversation,
 * right info rail. Reuses the shared `TicketList` / `TicketDetailHeader` /
 * `MessageBubble` / `TicketInfoSidebar` components. Selection is in-memory
 * React state (the inline split pane); each list row also surfaces an
 * "Open full page" icon that routes to `/support/:ticketId` for the
 * dedicated full-screen view. The create-ticket dialog lives in the
 * `Support` layout route, not here.
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Info, Plus, RotateCcw, Send, Ticket } from "lucide-react";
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
import { apiClient, buildApiUrl } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { useSubmitSatisfaction, useUserTickets } from "@/hooks/useSupportTickets";
import {
  SupportTicket,
  TicketMessage,
  TicketAttachment,
  TicketStatus,
} from "@/types/support";
import type { TicketListFilters } from "@/services/supportTicketsService";
import { TicketList } from "@/components/support/shared/TicketList";
import { TicketDetailHeader } from "@/components/support/shared/TicketDetailHeader";
import { MessageBubble } from "@/components/support/shared/MessageBubble";
import { TicketSatisfactionCard } from "@/components/support/shared/TicketSatisfactionCard";
import { DayDivider } from "@/components/support/shared/DayDivider";
import { TicketInfoSidebar } from "@/components/support/shared/TicketInfoSidebar";
import Markdown from "@/components/hosting/Markdown";
import {
  dayKey,
  dayLabel,
  isTerminalTicketStatus,
  TICKET_STATUS_META,
} from "@/components/support/shared/constants";
import { cn } from "@/lib/utils";

const SupportWorkspace: React.FC = () => {
  const { user } = useAuth();

  // Server-side filters, shared vocabulary with the admin inbox. Customers
  // default to the active queue so resolved/closed tickets don't crowd out work
  // that still needs attention -- the previous default was "all".
  const [listFilters, setListFilters] = useState<TicketListFilters>({
    status: "active",
    priority: "all",
    search: "",
    page: 1,
    limit: 25,
  });
  const ticketsQuery = useUserTickets(listFilters);
  const csatMutation = useSubmitSatisfaction();
  const tickets = useMemo(
    () => ticketsQuery.data?.tickets ?? [],
    [ticketsQuery.data],
  );
  const pagination = ticketsQuery.data?.pagination;
  const loading = ticketsQuery.isLoading;

  const [selectedTicket, setSelectedTicket] = useState<SupportTicket | null>(
    null,
  );
  const [replyMessage, setReplyMessage] = useState("");
  const [reopenRequestMessage, setReopenRequestMessage] = useState("");
  const [requestingReopen, setRequestingReopen] = useState(false);
  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const ticketStatusRef = useRef<TicketStatus | undefined>(undefined);

  // Non-critical wallet balance for the info rail.
  useEffect(() => {
    let cancelled = false;
    apiClient
      .get<{ balance: number; success: boolean }>("/payments/wallet/balance")
      .then((data) => {
        if (!cancelled && data.success) setWalletBalance(data.balance);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Clear selection when the active organization changes.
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

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  const getInitials = useCallback((value: string) => {
    const initials = value
      .split(" ")
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
    return initials || "??";
  }, []);

  const getTicketCreatorName = useCallback((ticket: SupportTicket) => {
    return (
      ticket.creator?.displayName ||
      ticket.creator?.email ||
      ticket.created_by ||
      "Unknown"
    );
  }, []);

  const isCurrentUserTicketAuthor = useCallback(
    (ticket: SupportTicket) =>
      Boolean(user?.id && ticket.created_by === user.id),
    [user?.id],
  );

  // -------------------------------------------------------------------------
  // Real-time updates for the selected ticket (cookie-auth SSE with backoff).
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!selectedTicket) return;

    let closed = false;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = () => {
      es = new EventSource(
        buildApiUrl(`/api/support/tickets/${selectedTicket.id}/stream`),
        { withCredentials: true },
      );
      eventSourceRef.current = es;

      es.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (
            data.type === "ticket_message" &&
            data.ticket_id === selectedTicket.id &&
            typeof data.message === "string"
          ) {
            const newMsg: TicketMessage = {
              id: data.message_id,
              ticket_id: data.ticket_id,
              sender_type: data.is_staff_reply ? "admin" : "user",
              sender_user_id: data.is_staff_reply
                ? undefined
                : data.sender_user_id,
              sender_name: data.is_staff_reply
                ? "Support Team"
                : typeof data.sender_name === "string"
                  ? data.sender_name
                  : "Unknown",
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
              if (data.is_staff_reply) toast.info("New reply received");
              return updated;
            });
            void ticketsQuery.refetch();
            setTimeout(scrollToBottom, 100);
          }

          if (
            data.type === "ticket_status_change" &&
            data.ticket_id === selectedTicket.id &&
            typeof data.new_status === "string"
          ) {
            if (data.new_status === ticketStatusRef.current) return;
            setSelectedTicket((prev) =>
              prev ? { ...prev, status: data.new_status } : prev,
            );
            void ticketsQuery.refetch();
            toast.info(
              `Ticket status updated to: ${data.new_status.replace("_", " ")}`,
            );
          }
        } catch (err) {
          if (import.meta.env.DEV) {
            console.error("Error parsing SSE message:", err);
          }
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
          apiClient.get<{ replies: any[]; error?: string }>(
            `/support/tickets/${ticket.id}/replies`,
          ),
          apiClient
            .get<{ attachments: TicketAttachment[]; error?: string }>(
              `/support/tickets/${ticket.id}/attachments`,
            )
            .catch(() => ({ attachments: [] })),
        ]);

        const msgs: TicketMessage[] = (data.replies || []).map((m: any) => ({
          id: m.id,
          ticket_id: m.ticket_id,
          sender_type: m.sender_type,
          sender_user_id: m.sender_user_id,
          sender_name:
            m.sender_type === "admin" ? "Support Team" : m.sender_name || "Unknown",
          message: m.message,
          created_at: m.created_at,
        }));

        setSelectedTicket((prev) =>
          prev
            ? { ...prev, messages: msgs, attachments: attData.attachments || [] }
            : prev,
        );
        setTimeout(scrollToBottom, 100);
      } catch (e: any) {
        toast.errorDescribed(
          "Failed to load messages",
          e.message || "Unknown error",
        );
      }
    },
    [scrollToBottom, selectedTicket?.id],
  );

  const handleResolveTicket = useCallback(async () => {
    if (!selectedTicket) return;
    try {
      const work = apiClient.put<{ ticket: SupportTicket }>(
        `/support/tickets/${selectedTicket.id}/status`,
        { status: "resolved" },
      );
      toast.promise(work, {
        loading: "Marking ticket as resolved…",
        success: "Ticket marked as resolved",
        error: (e: any) => e?.message || "Failed to update ticket status",
      });
      const res = await work;
      if (res.ticket) {
        setSelectedTicket((prev) =>
          prev ? { ...prev, status: "resolved" } : prev,
        );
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
        { status: "closed" },
      );
      toast.promise(work, {
        loading: "Closing ticket…",
        success: "Ticket closed",
        error: (e: any) => e?.message || "Failed to close ticket",
      });
      const res = await work;
      if (res.ticket) {
        setSelectedTicket((prev) =>
          prev ? { ...prev, status: "closed" } : prev,
        );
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
        { message: replyMessage.trim() },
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
          if (prev.messages.some((m) => m.id === newMsg.id)) return prev;
          return { ...prev, messages: [...prev.messages, newMsg] };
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
        payload,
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
          if (prev.messages.some((m) => m.id === newMsg.id)) return prev;
          return { ...prev, status: "open", messages: [...prev.messages, newMsg] };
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
  }, [selectedTicket, reopenRequestMessage, openTicket, ticketsQuery, scrollToBottom]);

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

  return (
    <div className="flex h-full min-h-0 w-full">
      {/* Sidebar — ticket list */}
      <div
        className={cn(
          "min-w-0 shrink-0 flex-col border-r border-border bg-muted/10 md:w-72 xl:w-80",
          selectedTicket ? "hidden md:flex" : "flex w-full",
        )}
      >
        <TicketList
          tickets={tickets}
          selectedTicketId={selectedTicket?.id || null}
          onSelectTicket={openTicket}
          isLoading={loading}
          showCustomer={false}
          className="min-w-0"
          hideHeading
          getOpenFullPageHref={(id) => `/support/${id}`}
          serverMode
          searchValue={listFilters.search ?? ""}
          onSearchChange={(search) =>
            setListFilters((prev) => ({ ...prev, search, page: 1 }))
          }
          statusValue={listFilters.status ?? "active"}
          onStatusFilterChange={(status) =>
            setListFilters((prev) => ({ ...prev, status, page: 1 }))
          }
          priorityValue={listFilters.priority ?? "all"}
          onPriorityFilterChange={(priority) =>
            setListFilters((prev) => ({ ...prev, priority, page: 1 }))
          }
          pagination={pagination}
          onPageChange={(page) => setListFilters((prev) => ({ ...prev, page }))}
        />
      </div>

      {/* Main — ticket detail */}
      <div
        className={cn(
          "min-w-0 flex-1 flex-col overflow-hidden bg-background",
          !selectedTicket ? "hidden md:flex" : "flex",
        )}
      >
        {!selectedTicket ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-6 p-8 text-center">
            <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
              <Ticket className="size-5 text-primary" />
            </IconStack>
            <div className="max-w-sm space-y-2">
              <h3 className="text-xl font-semibold tracking-tight">
                Select a ticket
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Choose a ticket from the list to view details and respond, or
                create a new one to get help.
              </p>
            </div>
            <Button className="gap-2" asChild>
              <a href="/support?create=1">
                <Plus className="h-4 w-4" />
                Create New Ticket
              </a>
            </Button>
          </div>
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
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
                  className="mb-2 w-full border-dashed border-primary/20 text-primary hover:bg-primary/5 lg:hidden"
                  onClick={() => setIsInfoOpen(true)}
                >
                  <Info className="mr-2 h-4 w-4" /> View Ticket Details &amp;
                  Balance
                </Button>
              </TicketDetailHeader>

              {/* Messages — full-width column (no max-w cap) */}
              <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-muted/5 p-6">
                <div className="mx-auto w-full space-y-6 px-4 md:px-8">
                  <div className="relative">
                    <div
                      className="absolute inset-0 flex items-center"
                      aria-hidden="true"
                    >
                      <div className="w-full border-t border-border" />
                    </div>
                    <div className="relative flex justify-center">
                      <span className="bg-background px-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Original Request
                      </span>
                    </div>
                  </div>

                  <div className="w-full rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-xs font-medium text-primary">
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
                            selectedTicket.organization_name ||
                              selectedTicket.organization_slug,
                            new Date(selectedTicket.created_at).toLocaleString(),
                          ]
                            .filter(Boolean)
                            .join(" • ")}
                        </span>
                      </div>
                    </div>
                    <Markdown
                      content={
                        selectedTicket.description || selectedTicket.message || ""
                      }
                      invert={false}
                      className="text-sm leading-relaxed text-foreground/90 prose-p:my-1.5 prose-ul:my-1.5 prose-ol:my-1.5 prose-headings:my-1.5"
                    />
                  </div>

                  {selectedTicket.messages.length > 0 && (
                    <div className="w-full space-y-6 pt-4">
                      {selectedTicket.messages.map((msg, i) => {
                        const prev =
                          i === 0
                            ? selectedTicket.created_at
                            : selectedTicket.messages[i - 1].created_at;
                        const showDivider =
                          dayKey(msg.created_at) !== dayKey(prev);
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

              {/* Reply box */}
              <div className="border-t border-border bg-background p-4 md:p-6">
                <div className="w-full space-y-4">
                  {selectedTicket.status === "closed" && (
                    <TicketSatisfactionCard
                      ticket={selectedTicket}
                      onSubmit={submitCsat}
                      isSubmitting={csatMutation.isPending}
                    />
                  )}
                  {isTerminalTicketStatus(selectedTicket.status) ? (
                    <div className="space-y-4 rounded-lg border border-dashed border-border bg-muted/30 p-6 text-center">
                      <p className="text-sm text-muted-foreground">
                        This ticket is{" "}
                        {TICKET_STATUS_META[selectedTicket.status].label.toLowerCase()}
                        . You can request to re-open it or create a new ticket.
                      </p>
                      <div className="mx-auto flex w-full max-w-xl flex-col items-center justify-center gap-3 sm:flex-row">
                        <Textarea
                          rows={2}
                          value={reopenRequestMessage}
                          onChange={(e) => setReopenRequestMessage(e.target.value)}
                          placeholder="Optional reason for re-opening..."
                          className="min-h-[80px] flex-1 resize-none"
                        />
                        <div className="flex w-full flex-col gap-2 sm:w-auto">
                          <Button
                            onClick={requestReopen}
                            disabled={requestingReopen}
                            className="w-full whitespace-nowrap"
                          >
                            <RotateCcw className="mr-2 h-4 w-4" />
                            {requestingReopen ? "Requesting..." : "Re-open Ticket"}
                          </Button>
                          <Button variant="outline" className="w-full" asChild>
                            <a href="/support?create=1">New Ticket</a>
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
                          className="min-h-[100px] resize-none pr-12 shadow-sm focus-visible:ring-primary/20"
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
                            className="h-8 w-8 rounded-full p-0"
                            title="Send Reply (Ctrl+Enter)"
                          >
                            <Send className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                      <div className="flex items-center justify-between px-1 text-xs text-muted-foreground">
                        <span>
                          Paste logs as text — file uploads are not available
                        </span>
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
              <SheetContent
                side="right"
                className="w-full border-l border-border p-0 sm:max-w-md"
              >
                <SheetHeader className="border-b border-border px-6 py-4">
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
  );
};

export default SupportWorkspace;
