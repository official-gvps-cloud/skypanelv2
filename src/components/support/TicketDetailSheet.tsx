/**
 * Admin ticket detail — full-screen master-detail view (no drawer).
 *
 * AdminSupportView swaps between SupportInbox (no ticket selected) and this
 * view. Layout is a viewport-locked live chat:
 *   header (shrink)
 *   body: conversation column (thread scroll + sticky composer) | details rail
 *
 * Details use shared TicketInfoSidebar (Related VPS / Related hosting, wallet,
 * assignment, SLA, attachments) so staff see the same resource context
 * customers do. Data via TanStack Query; SSE invalidation is wired in parent.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  CheckCircle,
  Clock,
  Container,
  Globe,
  Info,
  Lock,
  Mail,
  MailOpen,
  MoreHorizontal,
  RefreshCw,
  Send,
  Server,
  Sparkles,
  Trash2,
  TriangleAlert,
  User,
} from "lucide-react";

import { toast } from "@/lib/toast";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import { MessageBubble } from "@/components/support/shared/MessageBubble";
import { DayDivider } from "@/components/support/shared/DayDivider";
import { TicketInfoSidebar } from "@/components/support/shared/TicketInfoSidebar";
import Markdown from "@/components/hosting/Markdown";
import {
  TICKET_PRIORITY_BADGE_VARIANT,
  TICKET_PRIORITY_META,
  TICKET_STATUS_BADGE_VARIANT,
  TICKET_STATUS_META,
  dayKey,
  dayLabel,
  isSlaBreached,
} from "@/components/support/shared/constants";
import type { SupportTicket, TicketPriority, TicketStatus } from "@/types/support";
import {
  useAssignableMembers,
  useAssignTicket,
  useCreatorWalletBalance,
  useDeleteAttachment,
  useDeleteTicket,
  useSendReply,
  useTicketAttachments,
  useTicketDepartments,
  useTicketMacros,
  useTicketReplies,
  useToggleArchive,
  useToggleEscalation,
  useUpdatePriorityCategory,
  useUpdateTicketStatus,
  useUploadAttachment,
  useMarkReplyPrivate,
} from "@/hooks/useSupportTickets";

// ---------------------------------------------------------------------------
// Status action map
// ---------------------------------------------------------------------------

const STATUS_ACTIONS: Record<
  TicketStatus,
  Array<{
    status: TicketStatus;
    label: string;
    icon: React.ElementType;
    primary?: boolean;
  }>
> = {
  open: [
    { status: "in_progress", label: "In Progress", icon: Clock, primary: true },
    { status: "resolved", label: "Resolved", icon: CheckCircle },
    { status: "closed", label: "Close", icon: MailOpen },
  ],
  in_progress: [
    { status: "resolved", label: "Resolved", icon: CheckCircle, primary: true },
    { status: "open", label: "Open", icon: Mail },
    { status: "closed", label: "Close", icon: MailOpen },
  ],
  resolved: [
    { status: "closed", label: "Close", icon: MailOpen, primary: true },
    { status: "open", label: "Re-open", icon: RefreshCw },
    { status: "in_progress", label: "In Progress", icon: Clock },
  ],
  closed: [
    { status: "open", label: "Re-open", icon: RefreshCw, primary: true },
    { status: "resolved", label: "Resolved", icon: CheckCircle },
  ],
};

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface TicketDetailViewProps {
  ticket: SupportTicket | null;
  onBack: () => void;
  onDeleted?: () => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const TicketDetailView: React.FC<TicketDetailViewProps> = ({
  ticket,
  onBack,
  onDeleted,
}) => {
  const navigate = useNavigate();
  const ticketId = ticket?.id ?? null;

  const { data: messages = [] } = useTicketReplies(ticketId, true);
  const { data: attachments = [] } = useTicketAttachments(ticketId, true);
  const { data: members = [] } = useAssignableMembers(ticketId);
  const { data: macros = [] } = useTicketMacros();
  const { data: departmentData } = useTicketDepartments(true);
  const departments = useMemo(() => departmentData ?? [], [departmentData]);
  const { data: walletBalance } = useCreatorWalletBalance(
    ticket?.creator?.id ?? null,
  );

  const sendReplyMutation = useSendReply(true);
  const statusMutation = useUpdateTicketStatus();
  const escalateMutation = useToggleEscalation();
  const archiveMutation = useToggleArchive();
  const deleteTicketMutation = useDeleteTicket();
  const uploadAttachmentMutation = useUploadAttachment(true);
  const deleteAttachmentMutation = useDeleteAttachment(true);
  const patchMutation = useUpdatePriorityCategory();
  const assignMutation = useAssignTicket();
  const markPrivateMutation = useMarkReplyPrivate();

  const [replyText, setReplyText] = useState("");
  const [isInternal, setIsInternal] = useState(false);
  const [macroPickerOpen, setMacroPickerOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [attachmentDeleteId, setAttachmentDeleteId] = useState<string | null>(
    null,
  );
  const [infoOpen, setInfoOpen] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);

  useEffect(() => {
    setReplyText("");
    setIsInternal(false);
    setInfoOpen(false);
    stickToBottomRef.current = true;
  }, [ticketId]);

  useEffect(() => {
    if (!stickToBottomRef.current) return;
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  if (!ticket) return null;

  const escalated = Boolean(ticket.escalated);
  const breached = isSlaBreached(ticket);
  const statusMeta = TICKET_STATUS_META[ticket.status];
  const priorityMeta = TICKET_PRIORITY_META[ticket.priority];
  const primaryAction =
    STATUS_ACTIONS[ticket.status].find((a) => a.primary) ??
    STATUS_ACTIONS[ticket.status][0];
  const secondaryActions = STATUS_ACTIONS[ticket.status].filter(
    (a) => a !== primaryAction,
  );
  const requesterName =
    ticket.creator?.displayName ||
    ticket.creator?.name ||
    ticket.creator?.email ||
    "User";

  const hostingChipLabel = [ticket.hosting_domain, ticket.hosting_plan_name]
    .filter((part) => Boolean(part && String(part).trim()))
    .join(" · ");

  const handleThreadScroll = () => {
    const el = threadRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 80;
  };

  const handleSendReply = async () => {
    if (!ticketId || !replyText.trim()) return;
    const text = replyText.trim();
    setReplyText("");
    stickToBottomRef.current = true;
    try {
      await sendReplyMutation.mutateAsync({
        ticketId,
        input: { message: text, is_internal: isInternal },
      });
      toast.successDescribed(
        isInternal ? "Internal note saved" : "Reply sent",
        isInternal ? "Visible to staff only" : "The customer has been notified",
      );
    } catch (e: any) {
      toast.errorDescribed("Failed to send", e.message || "Unknown error");
      setReplyText(text);
    }
  };

  const handleStatus = async (status: TicketStatus) => {
    if (!ticketId) return;
    try {
      await statusMutation.mutateAsync({ ticketId, status });
      toast.successDescribed(
        "Status updated",
        `Ticket marked ${status.replace("_", " ")}`,
      );
    } catch (e: any) {
      toast.errorDescribed("Status update failed", e.message || "Unknown error");
    }
  };

  const handleEscalate = async (next?: boolean) => {
    if (!ticketId) return;
    const target = typeof next === "boolean" ? next : !escalated;
    try {
      await escalateMutation.mutateAsync({ ticketId, escalated: target });
      toast.success(target ? "Ticket escalated" : "Escalation cleared");
    } catch (e: any) {
      toast.errorDescribed("Escalation failed", e.message || "Unknown error");
    }
  };

  const handleArchive = async () => {
    if (!ticketId) return;
    const archiving = !ticket.archived_at;
    try {
      await archiveMutation.mutateAsync({ ticketId, archived: archiving });
      toast.success(archiving ? "Ticket archived" : "Ticket restored");
    } catch (e: any) {
      toast.errorDescribed("Archive failed", e.message || "Unknown error");
    }
  };

  const handleDelete = async () => {
    if (!ticketId) return;
    try {
      await deleteTicketMutation.mutateAsync(ticketId);
      toast.success("Ticket deleted");
      setDeleteConfirmOpen(false);
      onDeleted?.();
      onBack();
    } catch (e: any) {
      toast.errorDescribed("Delete failed", e.message || "Unknown error");
    }
  };

  const handleUploadAttachment = async (file: File) => {
    if (!ticketId) return;
    try {
      await uploadAttachmentMutation.mutateAsync({ ticketId, file });
      toast.successDescribed("Attachment uploaded", file.name);
    } catch (err: any) {
      toast.errorDescribed("Upload failed", err.message || "Unknown error");
    }
  };

  const handleDeleteAttachment = async () => {
    if (!ticketId || !attachmentDeleteId) return;
    try {
      await deleteAttachmentMutation.mutateAsync({
        ticketId,
        attachmentId: attachmentDeleteId,
      });
      toast.success("Attachment deleted");
      setAttachmentDeleteId(null);
    } catch (e: any) {
      toast.errorDescribed("Delete failed", e.message || "Unknown error");
    }
  };

  const handlePriorityChange = async (priority: TicketPriority) => {
    if (!ticketId) return;
    try {
      await patchMutation.mutateAsync({ ticketId, input: { priority } });
      toast.success("Priority updated");
    } catch (e: any) {
      toast.errorDescribed("Update failed", e.message || "Unknown error");
    }
  };

  const handleCategoryChange = async (category: string) => {
    if (!ticketId) return;
    try {
      await patchMutation.mutateAsync({
        ticketId,
        input: {
          category: category as
            | "general"
            | "technical"
            | "billing"
            | "feature_request",
        },
      });
      toast.success("Category updated");
    } catch (e: any) {
      toast.errorDescribed("Update failed", e.message || "Unknown error");
    }
  };

  const handleDepartmentChange = async (departmentId: string | null) => {
    if (!ticketId) return;
    try {
      await patchMutation.mutateAsync({
        ticketId,
        input: { department_id: departmentId },
      });
      toast.success(departmentId ? "Department updated" : "Department cleared");
    } catch (e: any) {
      toast.errorDescribed("Update failed", e.message || "Unknown error");
    }
  };

  const handleMarkPrivate = async (replyId: string) => {
    if (!ticketId) return;
    try {
      await markPrivateMutation.mutateAsync({ ticketId, replyId });
      toast.success("Message marked private");
    } catch (e: any) {
      toast.errorDescribed("Update failed", e.message || "Unknown error");
    }
  };

  const handleAssigneeChange = async (userId: string | null) => {
    if (!ticketId) return;
    try {
      await assignMutation.mutateAsync({ ticketId, assignedTo: userId });
      toast.success(userId ? "Assignee updated" : "Unassigned");
    } catch (e: any) {
      toast.errorDescribed("Assign failed", e.message || "Unknown error");
    }
  };

  const insertMacro = (body: string) => {
    setReplyText((prev) => (prev ? `${prev}\n\n${body}` : body));
    setMacroPickerOpen(false);
  };

  const PrimaryIcon = primaryAction.icon;

  const sidebarProps = {
    ticket,
    walletBalance:
      typeof walletBalance === "number" ? walletBalance : undefined,
    isAdmin: true as const,
    showRequester: true,
    assignableMembers: members,
    onPriorityChange: handlePriorityChange,
    onCategoryChange: handleCategoryChange,
    onDepartmentChange: handleDepartmentChange,
    departments,
    onAssigneeChange: handleAssigneeChange,
    onEscalateToggle: (next: boolean) => {
      void handleEscalate(next);
    },
    attachments,
    onUploadAttachment: (file: File) => {
      void handleUploadAttachment(file);
    },
    onDeleteAttachment: (id: string) => setAttachmentDeleteId(id),
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* Header */}
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border bg-card px-4 py-3 sm:px-6">
        <Button
          variant="outline"
          size="sm"
          className="-ml-1 gap-1.5"
          onClick={onBack}
        >
          <ArrowLeft className="size-3.5" />
          Back to inbox
        </Button>
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="truncate text-base font-semibold leading-snug text-foreground">
            {ticket.subject}
          </h2>
          <p className="truncate text-xs text-muted-foreground">
            {requesterName}
            {ticket.organization_name ? ` · ${ticket.organization_name}` : ""}
            {" · "}
            <span className="tabular-nums">{ticket.id.slice(0, 8)}…</span>
          </p>
          {(ticket.vps_id || ticket.hosting_subscription_id || ticket.platform_server_id) && (
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs text-muted-foreground">
              {ticket.vps_id && (
                <span className="inline-flex min-w-0 max-w-full items-center gap-1">
                  <Server className="size-3 shrink-0 opacity-70" />
                  <span className="truncate font-medium text-foreground">
                    {ticket.vps_label || "Linked VPS"}
                  </span>
                </span>
              )}
              {ticket.platform_server_id && (
                <span className="inline-flex min-w-0 max-w-full items-center gap-1">
                  <Container className="size-3 shrink-0 opacity-70" />
                  <span className="truncate font-medium text-foreground">
                    {ticket.platform_server_label || "Linked App Platform"}
                  </span>
                </span>
              )}
              {ticket.hosting_subscription_id && (
                <span className="inline-flex min-w-0 max-w-full items-center gap-1">
                  <Globe className="size-3 shrink-0 opacity-70" />
                  <span className="truncate font-medium text-foreground">
                    {hostingChipLabel || "Linked hosting"}
                  </span>
                </span>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={TICKET_STATUS_BADGE_VARIANT[ticket.status]} size="sm">
            {statusMeta?.label ?? ticket.status}
          </Badge>
          <Badge
            variant={TICKET_PRIORITY_BADGE_VARIANT[ticket.priority]}
            size="sm"
          >
            {priorityMeta?.label ?? ticket.priority}
          </Badge>
          {escalated && (
            <Badge variant="destructive-light" size="sm">
              <TriangleAlert className="mr-1 size-3" />
              Escalated
            </Badge>
          )}
          {breached && (
            <Badge variant="destructive" size="sm">
              <Clock className="mr-1 size-3" />
              SLA breached
            </Badge>
          )}
        </div>
        <Button
          size="sm"
          className="h-8 gap-1.5"
          onClick={() => handleStatus(primaryAction.status)}
          disabled={statusMutation.isPending}
        >
          <PrimaryIcon className="size-3.5" />
          {primaryAction.label}
        </Button>
        {secondaryActions.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" className="h-8">
                Status
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {secondaryActions.map((action) => {
                const Icon = action.icon;
                return (
                  <DropdownMenuItem
                    key={action.status}
                    onClick={() => handleStatus(action.status)}
                  >
                    <Icon className="size-4" />
                    {action.label}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button
          size="sm"
          variant="outline"
          className="h-8 gap-1.5 lg:hidden"
          onClick={() => setInfoOpen(true)}
        >
          <Info className="size-3.5" />
          Details
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="More ticket actions"
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onClick={() => void handleEscalate()}>
              <TriangleAlert className="size-4" />
              {escalated ? "Clear escalation" : "Escalate"}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void handleArchive()}>
              {ticket.archived_at ? (
                <ArchiveRestore className="size-4" />
              ) : (
                <Archive className="size-4" />
              )}
              {ticket.archived_at ? "Restore" : "Archive"}
            </DropdownMenuItem>
            {ticket.creator?.id && (
              <DropdownMenuItem
                onClick={() => navigate(`/admin/customers/users/${ticket.creator?.id}`)}
              >
                <User className="size-4" />
                View customer
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onClick={() => setDeleteConfirmOpen(true)}
            >
              <Trash2 className="size-4" />
              Delete ticket
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Body: chat column + details rail */}
      <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        {/* Conversation */}
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-muted/5">
          <div
            ref={threadRef}
            onScroll={handleThreadScroll}
            className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
          >
            <div className="space-y-4 p-4 sm:p-6">
              <div className="border border-border bg-card p-4 shadow-sm border-l-2 border-l-primary/40">
                <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
                  <Lock className="size-3" />
                  Original request
                </div>
                <div className="mb-2 flex items-center gap-2">
                  <div className="flex size-8 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground">
                    {requesterName
                      .split(" ")
                      .map((p) => p[0])
                      .join("")
                      .slice(0, 2)
                      .toUpperCase()}
                  </div>
                  <div className="flex flex-col">
                    <span className="text-sm font-medium">{requesterName}</span>
                    <span className="text-xs text-muted-foreground">
                      {new Date(ticket.created_at).toLocaleString()}
                    </span>
                  </div>
                </div>
                <Markdown
                  content={ticket.message || ""}
                  invert={false}
                  className="text-sm leading-relaxed text-foreground/90 prose-p:my-1.5 prose-ul:my-1.5 prose-ol:my-1.5 prose-headings:my-1.5"
                />
              </div>

              {messages.length > 0 && (
                <div className="space-y-4 pt-1">
                  {messages.map((msg, i) => {
                    const prev =
                      i === 0 ? ticket.created_at : messages[i - 1].created_at;
                    const showDivider = dayKey(msg.created_at) !== dayKey(prev);
                    return (
                      <React.Fragment key={msg.id}>
                        {showDivider && (
                          <DayDivider label={dayLabel(msg.created_at)} />
                        )}
                        <MessageBubble
                          message={msg}
                          isCurrentUser={msg.sender_type === "admin"}
                          showSenderName
                          attachments={attachments}
                          isAdmin
                          ticketId={ticketId ?? undefined}
                          onMarkPrivate={handleMarkPrivate}
                          markingPrivate={markPrivateMutation.isPending}
                        />
                      </React.Fragment>
                    );
                  })}
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          </div>

          {/* Composer — sticky under thread only */}
          <div className="shrink-0 border-t border-border bg-background px-4 py-3 sm:px-6">
            <div className="relative">
              <Textarea
                rows={3}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={
                  isInternal
                    ? "Write an internal note (staff only)…"
                    : "Type your reply…"
                }
                className={cn(
                  "min-h-[80px] resize-none pr-12 text-sm",
                  isInternal && "border-violet-500/40 bg-violet-500/5",
                )}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    void handleSendReply();
                  }
                }}
              />
              <Button
                size="sm"
                onClick={() => void handleSendReply()}
                disabled={!replyText.trim() || sendReplyMutation.isPending}
                className="absolute bottom-2.5 right-2.5 size-8 rounded-full p-0"
                title={
                  isInternal
                    ? "Save note (Ctrl+Enter)"
                    : "Send reply (Ctrl+Enter)"
                }
              >
                <Send className="size-4" />
              </Button>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Checkbox
                    checked={isInternal}
                    onCheckedChange={(v) => setIsInternal(v === true)}
                  />
                  Internal note
                </label>
                <Popover open={macroPickerOpen} onOpenChange={setMacroPickerOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 gap-1 px-2 text-xs"
                    >
                      <Sparkles className="size-3.5" />
                      Insert macro
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-72 p-0">
                    <Command>
                      <CommandInput placeholder="Search macros…" />
                      <CommandList className="max-h-64">
                        <CommandEmpty>No macros yet.</CommandEmpty>
                        <CommandGroup>
                          {macros.map((macro) => (
                            <CommandItem
                              key={macro.id}
                              value={macro.title}
                              onSelect={() => insertMacro(macro.body)}
                            >
                              <div className="min-w-0">
                                <div className="truncate text-sm font-medium">
                                  {macro.title}
                                </div>
                                <div className="truncate text-xs text-muted-foreground">
                                  {macro.body}
                                </div>
                              </div>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </div>
              <span className="text-xs text-muted-foreground">
                Ctrl+Enter to send
              </span>
            </div>
          </div>
        </div>

        {/* Details rail — full height, independent scroll via TicketInfoSidebar */}
        <div className="hidden h-full min-h-0 min-w-0 overflow-hidden border-l border-border bg-card lg:flex lg:flex-col">
          <TicketInfoSidebar
            {...sidebarProps}
            className="h-full min-h-0 w-full border-l-0 bg-card"
          />
        </div>
      </div>

      {/* Mobile details sheet */}
      <Sheet open={infoOpen} onOpenChange={setInfoOpen}>
        <SheetContent
          side="right"
          className="flex w-full flex-col border-l border-border p-0 sm:max-w-md"
        >
          <SheetHeader className="shrink-0 border-b border-border px-4 py-3">
            <SheetTitle>Ticket details</SheetTitle>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-hidden">
            <TicketInfoSidebar
              {...sidebarProps}
              className="h-full min-h-0 w-full border-none bg-background"
            />
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete this ticket permanently?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This removes the ticket, all replies, and all attachments. This
              cannot be undone. Consider archiving instead if you want to keep
              the record.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => void handleDelete()}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!attachmentDeleteId}
        onOpenChange={(o) => !o && setAttachmentDeleteId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete attachment?</AlertDialogTitle>
            <AlertDialogDescription>
              The file will be removed from disk. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => void handleDeleteAttachment()}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default TicketDetailView;
