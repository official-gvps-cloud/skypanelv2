/**
 * SupportTicketDetail — customer full-screen ticket route `/support/:ticketId`.
 *
 * Mirrors the AIDesk `/tickets/:id` page: a Back button, the subject +
 * meta header, a two-column body (conversation + composer on the left,
 * the restyled info rail on the right). Loads the ticket from the cached
 * user-tickets list and fetches replies/attachments via the shared hooks.
 * Resolve/close use the customer `PUT /support/tickets/:id/status` path;
 * reopen uses the customer reopen-request endpoint. Real-time updates come
 * from the cookie-auth SSE stream.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useOutletContext, useParams } from "react-router-dom";
import { ArrowLeft, RotateCcw, Send } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { apiClient, buildApiUrl } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import {
  useUserTicket,
  useTicketReplies,
  useTicketAttachments,
  useSubmitSatisfaction,
} from "@/hooks/useSupportTickets";
import {
  SupportTicket,
  TicketStatus,
} from "@/types/support";
import { MessageBubble } from "@/components/support/shared/MessageBubble";
import { TicketSatisfactionCard } from "@/components/support/shared/TicketSatisfactionCard";
import { DayDivider } from "@/components/support/shared/DayDivider";
import { TicketInfoSidebar } from "@/components/support/shared/TicketInfoSidebar";
import Markdown from "@/components/hosting/Markdown";
import { SupportViewToggle } from "@/components/support/SupportHeader";
import {
  dayKey,
  dayLabel,
  isTerminalTicketStatus,
  TICKET_STATUS_META,
  TICKET_PRIORITY_META,
} from "@/components/support/shared/constants";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface SupportOutletContext {
  onNewTicket: () => void;
}

function shortId(id: string): string {
  return id.slice(0, 8);
}

const SupportTicketDetail: React.FC = () => {
  const { ticketId } = useParams<{ ticketId: string }>();
  const navigate = useNavigate();
  const { onNewTicket } = useOutletContext<SupportOutletContext>();
  const { user } = useAuth();

  // Fetched by id rather than located in the list: the list is filtered and
  // paginated, so it is not a reliable index for a deep-linked ticket.
  const ticketQuery = useUserTicket(ticketId);
  const listTicket = ticketQuery.data ?? null;

  const repliesQuery = useTicketReplies(ticketId, false);
  const attachmentsQuery = useTicketAttachments(ticketId, false);
  const csatMutation = useSubmitSatisfaction();

  // Local copy of the ticket so SSE/reply optimistic updates can mutate
  // status/messages without waiting for the list query to refetch.
  const [ticket, setTicket] = useState<SupportTicket | null>(listTicket);
  useEffect(() => {
    setTicket(listTicket);
  }, [listTicket]);

  const replies = useMemo(() => repliesQuery.data ?? [], [repliesQuery.data]);
  const attachments = useMemo(
    () => attachmentsQuery.data ?? [],
    [attachmentsQuery.data],
  );

  // Merge the list ticket with live replies/attachments for the thread.
  const liveTicket: SupportTicket | null = useMemo(() => {
    if (!ticket) return null;
    return {
      ...ticket,
      messages: replies,
      attachments,
    };
  }, [ticket, replies, attachments]);

  const [replyMessage, setReplyMessage] = useState("");
  const [reopenRequestMessage, setReopenRequestMessage] = useState("");
  const [requestingReopen, setRequestingReopen] = useState(false);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const ticketStatusRef = useRef<TicketStatus | undefined>(undefined);

  useEffect(() => {
    ticketStatusRef.current = ticket?.status;
  }, [ticket?.status]);

  useEffect(() => {
    setReplyMessage("");
    setReopenRequestMessage("");
  }, [ticketId]);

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

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [replies.length, scrollToBottom]);

  const getInitials = useCallback((value: string) => {
    const initials = value
      .split(" ")
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
    return initials || "??";
  }, []);

  const getTicketCreatorName = useCallback((t: SupportTicket) => {
    return (
      t.creator?.displayName || t.creator?.email || t.created_by || "Unknown"
    );
  }, []);

  const isCurrentUserTicketAuthor = useCallback(
    (t: SupportTicket) => Boolean(user?.id && t.created_by === user.id),
    [user?.id],
  );

  // -------------------------------------------------------------------------
  // Real-time SSE for this ticket (cookie-auth, exponential backoff).
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!ticketId) return;
    let closed = false;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = () => {
      es = new EventSource(
        buildApiUrl(`/api/support/tickets/${ticketId}/stream`),
        { withCredentials: true },
      );
      eventSourceRef.current = es;

      es.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (
            data.type === "ticket_message" &&
            data.ticket_id === ticketId &&
            typeof data.message === "string"
          ) {
            repliesQuery.refetch();
            if (data.is_staff_reply) toast.info("New reply received");
          }
          if (
            data.type === "ticket_status_change" &&
            data.ticket_id === ticketId &&
            typeof data.new_status === "string"
          ) {
            if (data.new_status === ticketStatusRef.current) return;
            setTicket((prev) =>
              prev ? { ...prev, status: data.new_status } : prev,
            );
            ticketQuery.refetch();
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
  }, [ticketId]); // eslint-disable-line react-hooks/exhaustive-deps

  // -------------------------------------------------------------------------
  // Mutations — customer paths.
  // -------------------------------------------------------------------------
  const handleResolveTicket = useCallback(async () => {
    if (!ticket) return;
    try {
      const work = apiClient.put<{ ticket: SupportTicket }>(
        `/support/tickets/${ticket.id}/status`,
        { status: "resolved" },
      );
      toast.promise(work, {
        loading: "Marking ticket as resolved…",
        success: "Ticket marked as resolved",
        error: (e: any) => e?.message || "Failed to update ticket status",
      });
      const res = await work;
      if (res.ticket) {
        setTicket((prev) => (prev ? { ...prev, status: "resolved" } : prev));
      }
      await ticketQuery.refetch();
    } catch (err) {
      console.error("Resolve ticket error:", err);
    }
  }, [ticket, ticketQuery]);

  const handleCloseTicket = useCallback(async () => {
    if (!ticket) return;
    try {
      const work = apiClient.put<{ ticket: SupportTicket }>(
        `/support/tickets/${ticket.id}/status`,
        { status: "closed" },
      );
      toast.promise(work, {
        loading: "Closing ticket…",
        success: "Ticket closed",
        error: (e: any) => e?.message || "Failed to close ticket",
      });
      const res = await work;
      if (res.ticket) {
        setTicket((prev) => (prev ? { ...prev, status: "closed" } : prev));
      }
      await ticketQuery.refetch();
    } catch (err) {
      console.error("Close ticket error:", err);
    }
  }, [ticket, ticketQuery]);

  const sendReply = useCallback(async () => {
    if (!ticket || !replyMessage.trim()) return;
    if (isTerminalTicketStatus(ticket.status)) {
      toast.error(
        "This ticket is closed. Request a reopen to continue.",
      );
      return;
    }
    try {
      const work = apiClient.post<{ reply: any; error?: string }>(
        `/support/tickets/${ticket.id}/replies`,
        { message: replyMessage.trim() },
      );
      toast.promise(work, {
        loading: "Sending reply…",
        success: "Reply sent",
        error: (e: any) => e?.message || "Failed to send reply",
      });
      await work;
      setReplyMessage("");
      await repliesQuery.refetch();
      setTimeout(scrollToBottom, 100);
    } catch (error: any) {
      console.error("Failed to send reply:", error);
    }
  }, [ticket, replyMessage, repliesQuery, scrollToBottom]);

  const requestReopen = useCallback(async () => {
    if (!ticket) return;
    if (!isTerminalTicketStatus(ticket.status)) {
      toast.error("Only resolved or closed tickets can be reopened.");
      return;
    }
    setRequestingReopen(true);
    try {
      const note = reopenRequestMessage.trim();
      const payload = note ? { message: note } : {};
      const work = apiClient.post<{ reply: any; error?: string }>(
        `/support/tickets/${ticket.id}/reopen-request`,
        payload,
      );
      toast.promise(work, {
        loading: "Requesting re-open…",
        success: "Re-open request sent to support staff",
        error: (e: any) => e?.message || "Failed to request reopen",
      });
      await work;
      setReopenRequestMessage("");
      setTicket((prev) => (prev ? { ...prev, status: "open" } : prev));
      await repliesQuery.refetch();
      await ticketQuery.refetch();
    } catch (error: any) {
      console.error("Failed to request reopen:", error);
    } finally {
      setRequestingReopen(false);
    }
  }, [ticket, reopenRequestMessage, repliesQuery, ticketQuery]);

  const submitCsat = async (score: number, comment?: string) => {
    if (!ticket) return;
    try {
      const csat = await csatMutation.mutateAsync({
        ticketId: ticket.id,
        score,
        comment,
      });
      setTicket((prev) =>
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

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  if (!ticketQuery.isFetched) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-sm text-muted-foreground">
        Loading ticket…
      </div>
    );
  }

  if (!liveTicket) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
        <h2 className="text-xl font-semibold tracking-tight">
          Ticket not found
        </h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          This ticket may have been removed, or you don&apos;t have access to
          it.
        </p>
        <Button variant="outline" onClick={() => navigate("/support")}>
          Back to support
        </Button>
      </div>
    );
  }

  const statusMeta = TICKET_STATUS_META[liveTicket.status];
  const priorityMeta = TICKET_PRIORITY_META[liveTicket.priority];
  const canAct = !isTerminalTicketStatus(liveTicket.status);
  const isTerminal = isTerminalTicketStatus(liveTicket.status);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Single top bar: Back + Workspace/Table + New ticket + ticket actions */}
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-4 sm:px-6">
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5 text-muted-foreground hover:text-foreground"
          onClick={() => navigate(-1)}
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </Button>
        <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-3">
          <SupportViewToggle />
          <Button onClick={onNewTicket} size="sm" className="gap-1.5">
            New ticket
          </Button>
          {canAct && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={handleResolveTicket}
                className="gap-1 border-emerald-500/40 text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"
              >
                Resolve
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={handleCloseTicket}
                className="text-muted-foreground hover:text-foreground"
              >
                Close
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Header: subject + meta */}
      <div className="flex flex-col gap-2 border-b border-border px-4 py-4 sm:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="min-w-0 flex-1 break-words text-xl font-semibold leading-tight">
            {liveTicket.subject}
          </h1>
          <Badge
            variant="outline"
            className={cn("h-6 px-2.5 text-xs font-medium", statusMeta.className)}
          >
            {statusMeta.label}
          </Badge>
          <Badge
            variant="outline"
            className={cn("h-6 px-2.5 text-xs font-medium", priorityMeta.className)}
          >
            {priorityMeta.label}
          </Badge>
        </div>
        <p className="font-mono text-xs text-muted-foreground">
          #{shortId(liveTicket.id)} · {liveTicket.category.replace("_", " ")} ·{" "}
          {new Date(liveTicket.created_at).toLocaleDateString(undefined, {
            year: "numeric",
            month: "short",
            day: "numeric",
          })}
        </p>
      </div>

      {/* Body: conversation + sidebar */}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[minmax(0,1fr)_minmax(0,320px)]">
        {/* Conversation + composer */}
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-muted/5 p-6">
            <div className="mx-auto w-full max-w-3xl space-y-6 px-4 md:px-8">
              {/* Original request */}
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
                    {isCurrentUserTicketAuthor(liveTicket)
                      ? "You"
                      : getInitials(getTicketCreatorName(liveTicket))}
                  </div>
                  <div className="flex flex-col">
                    <span className="text-sm font-medium">
                      {isCurrentUserTicketAuthor(liveTicket)
                        ? "You"
                        : getTicketCreatorName(liveTicket)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {[
                        !isCurrentUserTicketAuthor(liveTicket)
                          ? liveTicket.creator?.email
                          : null,
                        liveTicket.organization_name ||
                          liveTicket.organization_slug,
                        new Date(liveTicket.created_at).toLocaleString(),
                      ]
                        .filter(Boolean)
                        .join(" • ")}
                    </span>
                  </div>
                </div>
                <Markdown
                  content={liveTicket.description || liveTicket.message || ""}
                  invert={false}
                  className="text-sm leading-relaxed text-foreground/90 prose-p:my-1.5 prose-ul:my-1.5 prose-ol:my-1.5 prose-headings:my-1.5"
                />
              </div>

              {/* Replies */}
              {liveTicket.messages.length > 0 && (
                <div className="w-full space-y-6 pt-4">
                  {liveTicket.messages.map((msg, i) => {
                    const prev =
                      i === 0
                        ? liveTicket.created_at
                        : liveTicket.messages[i - 1].created_at;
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
                          attachments={liveTicket.attachments}
                          ticketId={liveTicket.id}
                        />
                      </React.Fragment>
                    );
                  })}
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          </div>

          {/* Composer */}
          <div className="border-t border-border bg-background p-4 md:p-6">
            <div className="mx-auto w-full max-w-3xl space-y-4">
              {liveTicket.status === "closed" && (
                <TicketSatisfactionCard
                  ticket={liveTicket}
                  onSubmit={submitCsat}
                  isSubmitting={csatMutation.isPending}
                />
              )}
              {isTerminal ? (
                <div className="space-y-4 rounded-lg border border-dashed border-border bg-muted/30 p-6 text-center">
                  <p className="text-sm text-muted-foreground">
                    This ticket is {statusMeta.label.toLowerCase()}. You can
                    request to re-open it or create a new ticket.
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

        {/* Right rail — restyled info sidebar (kept per your choice) */}
        <div className="hidden min-h-0 overflow-hidden border-l border-border lg:flex">
          <TicketInfoSidebar
            ticket={liveTicket}
            walletBalance={walletBalance}
            showRequester={false}
            attachments={liveTicket.attachments}
            className="h-full w-full border-none bg-background"
          />
        </div>
      </div>
    </div>
  );
};

export default SupportTicketDetail;
