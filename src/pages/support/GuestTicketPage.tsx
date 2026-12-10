import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Send } from "lucide-react";

import { MessageBubble } from "@/components/support/shared/MessageBubble";
import { TicketSatisfactionCard } from "@/components/support/shared/TicketSatisfactionCard";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  TICKET_PRIORITY_META,
  TICKET_STATUS_META,
  isTerminalTicketStatus,
} from "@/components/support/shared/constants";
import {
  useGuestReply,
  useGuestSatisfaction,
  useGuestTicket,
} from "@/hooks/useSupportTickets";
import { toast } from "@/lib/toast";
import { BRAND_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";
import Markdown from "@/components/hosting/Markdown";
import PublicLayout from "@/components/PublicLayout";

const TOKEN_PATTERN = /^[a-f0-9]{64}$/i;

export default function GuestTicketPage() {
  const { token = "" } = useParams<{ token: string }>();
  const tokenOk = TOKEN_PATTERN.test(token);
  const guestQuery = useGuestTicket(tokenOk ? token : null);
  const replyMutation = useGuestReply();
  const csatMutation = useGuestSatisfaction();
  const [replyMessage, setReplyMessage] = useState("");

  const ticket = guestQuery.data?.ticket ?? null;
  const replies = useMemo(
    () => guestQuery.data?.replies ?? [],
    [guestQuery.data],
  );

  const handleReply = async () => {
    const message = replyMessage.trim();
    if (!message || !tokenOk) return;
    try {
      await replyMutation.mutateAsync({ token, message });
      setReplyMessage("");
      toast.success("Reply sent");
    } catch (e: any) {
      toast.errorDescribed("Reply failed", e.message || "Unknown error");
    }
  };

  const handleCsat = async (score: number, comment?: string) => {
    try {
      await csatMutation.mutateAsync({ token, score, comment });
      toast.success("Thanks for the rating");
    } catch (e: any) {
      toast.errorDescribed("Rating failed", e.message || "Unknown error");
    }
  };

  const statusMeta = ticket ? TICKET_STATUS_META[ticket.status] : null;
  const priorityMeta = ticket ? TICKET_PRIORITY_META[ticket.priority] : null;
  const terminal = ticket ? isTerminalTicketStatus(ticket.status) : false;

  return (
    <PublicLayout>
      <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-10">
        <div className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {BRAND_NAME} support
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">
            {ticket?.subject || "Support ticket"}
          </h1>
          <p className="text-sm text-muted-foreground">
            You opened this from an email link. Sign in for the full portal, or
            reply here.
          </p>
        </div>

        {!tokenOk || guestQuery.isError ? (
          <div className="space-y-3 rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-6">
            <p className="font-medium">This link is invalid or expired.</p>
            <p className="text-sm text-muted-foreground">
              Sign in to view your tickets, or contact support from a new
              request.
            </p>
            <Button asChild>
              <Link to="/login">Sign in</Link>
            </Button>
          </div>
        ) : guestQuery.isLoading || !ticket ? (
          <p className="text-sm text-muted-foreground">Loading ticket…</p>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              {statusMeta && (
                <Badge
                  variant="outline"
                  className={cn("h-6 px-2.5 text-xs", statusMeta.className)}
                >
                  {statusMeta.label}
                </Badge>
              )}
              {priorityMeta && (
                <Badge
                  variant="outline"
                  className={cn("h-6 px-2.5 text-xs", priorityMeta.className)}
                >
                  {priorityMeta.label}
                </Badge>
              )}
              {ticket.department_name && (
                <span className="text-xs text-muted-foreground">
                  {ticket.department_name}
                </span>
              )}
            </div>

            <div className="space-y-2 rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Original request
              </p>
              <Markdown
                content={ticket.message || ticket.description || ""}
                invert={false}
                className="text-sm leading-relaxed prose-p:my-1.5"
              />
            </div>

            {replies.length > 0 && (
              <div className="space-y-4">
                {replies.map((msg) => (
                  <MessageBubble
                    key={msg.id}
                    message={msg}
                    isCurrentUser={msg.sender_type === "user"}
                    showSenderName
                  />
                ))}
              </div>
            )}

            {ticket.status === "closed" && (
              <TicketSatisfactionCard
                ticket={ticket}
                onSubmit={handleCsat}
                isSubmitting={csatMutation.isPending}
              />
            )}

            {terminal ? (
              <p className="text-sm text-muted-foreground">
                This ticket is {statusMeta?.label.toLowerCase() ?? "closed"}.{" "}
                <Link to="/login" className="text-primary underline-offset-4 hover:underline">
                  Sign in
                </Link>{" "}
                to request a reopen.
              </p>
            ) : (
              <div className="space-y-2">
                <Textarea
                  rows={4}
                  value={replyMessage}
                  onChange={(e) => setReplyMessage(e.target.value)}
                  placeholder="Write a reply…"
                  className="resize-none"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      void handleReply();
                    }
                  }}
                />
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">
                    Ctrl+Enter to send
                  </span>
                  <Button
                    size="sm"
                    onClick={() => void handleReply()}
                    disabled={!replyMessage.trim() || replyMutation.isPending}
                  >
                    <Send className="size-3.5" />
                    {replyMutation.isPending ? "Sending…" : "Send reply"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </PublicLayout>
  );
}
