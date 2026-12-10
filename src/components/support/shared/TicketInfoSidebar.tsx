import React, { useState, lazy, Suspense } from "react";
import {
  AlertTriangle,
  Calendar,
  Copy,
  Clock,
  CreditCard,
  Download,
  Eye,
  FileText,
  Flame,
  Container,
  Globe,
  Hash,
  Info,
  MapPin,
  Paperclip,
  Server,
  User,
  UserCog,
  Shield,
  Building2,
  Star,
  Link2,
  Tag,
  ExternalLink,
  Terminal,
  Trash2,
  Upload,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Link } from "react-router-dom";
import { toast } from "@/lib/toast";
import { SupportTicket, TicketAttachment, TicketDepartment, TicketPriority } from "@/types/support";
import {
  TICKET_STATUS_META,
  TICKET_PRIORITY_META,
  TICKET_ATTACHMENT_ACCEPT,
  getSlaState,
} from "./constants";
import { CATEGORY_OPTIONS, PRIORITY_OPTIONS } from "./CreateTicketDialog";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
const LazySSHTerminal = lazy(() =>
  import("@/components/VPS/SSHTerminal").then((m) => ({ default: m.SSHTerminal })),
);
import { formatTicketDateTimeLabel } from "@/lib/supportTicketDisplay";
import { buildApiUrl } from "@/lib/api";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";

export interface AssignableOrgMember {
  userId: string;
  userName: string | null;
  userEmail: string | null;
}

interface TicketInfoSidebarProps {
  ticket: SupportTicket;
  walletBalance?: number | null;
  isAdmin?: boolean;
  showRequester?: boolean;
  clientName?: string;
  clientEmail?: string;
  className?: string;
  /** Admin-only: editable priority/category/department, assignment, escalation, attachments. */
  onPriorityChange?: (priority: TicketPriority) => void;
  onCategoryChange?: (category: string) => void;
  onDepartmentChange?: (departmentId: string | null) => void;
  departments?: TicketDepartment[];
  onEscalateToggle?: (escalated: boolean) => void;
  assignableMembers?: AssignableOrgMember[];
  onAssigneeChange?: (userId: string | null) => void;
  attachments?: TicketAttachment[];
  onUploadAttachment?: (file: File) => void;
  onDeleteAttachment?: (attachmentId: string) => void;
  /**
   * FM3: email of the current viewer. In the user view the delete affordance is
   * only shown for attachments the viewer uploaded (admins pass nothing here and
   * rely on their own admin-scoped delete handler which is always rendered).
   */
  currentViewerEmail?: string | null;
}

export const TicketInfoSidebar: React.FC<TicketInfoSidebarProps> = ({
  ticket,
  walletBalance,
  isAdmin = false,
  showRequester = false,
  clientName,
  clientEmail,
  className,
  onPriorityChange,
  onCategoryChange,
  onDepartmentChange,
  departments,
  onEscalateToggle,
  assignableMembers,
  onAssigneeChange,
  attachments,
  onUploadAttachment,
  onDeleteAttachment,
  currentViewerEmail,
}) => {
  const [isSSHOpen, setIsSSHOpen] = useState(false);
  const slaState = getSlaState(ticket, { isAdmin });
  const shouldShowRequester = isAdmin || showRequester;
  const requesterName = clientName || ticket.creator?.displayName || ticket.created_by || "Unknown User";
  const requesterEmail = clientEmail || ticket.creator?.email || undefined;
  const organizationLabel = ticket.organization_name || ticket.organization_slug || "Organization";
  const canViewHosting =
    isAdmin === true &&
    Boolean(ticket.hosting_subscription_id) &&
    ticket.hosting_subscription_is_active === true &&
    ticket.hosting_plan_is_active === true;

  const { formatLedger } = useMoneyFormat();
  const formatCurrency = (amount: number) =>
    isAdmin
      ? new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: "USD",
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(amount)
      : formatLedger(amount);

  const handleSSHClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!ticket.vps_id) return;
    setIsSSHOpen(true);
  };

  const handleCopy = async (value: string, label: string) => {
    if (!value) return;

    try {
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        navigator.clipboard.writeText
      ) {
        await navigator.clipboard.writeText(value);
        toast.short(`${label} copied to clipboard`);
        return;
      }

      const textArea = document.createElement("textarea");
      textArea.value = value;
      textArea.style.position = "fixed";
      textArea.style.left = "-999999px";
      textArea.style.top = "-999999px";
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();

      const successful = document.execCommand("copy");
      document.body.removeChild(textArea);

      if (successful) {
        toast.short(`${label} copied to clipboard`);
      } else {
        throw new Error("Copy command failed");
      }
    } catch (error) {
      console.error('Failed to copy ticket info field', {
        label: label.toLowerCase(),
      }, error);
      toast.error("Unable to copy to clipboard. Please copy manually.");
    }
  };

  return (
    <>
      <div
        className={cn(
          "flex h-full min-h-0 min-w-0 flex-col overflow-hidden border-l border-border bg-muted/10",
          className,
        )}
      >
      {/* Plain overflow-y-auto (not Radix ScrollArea). ScrollArea injects an
          inner `display: table; min-width: 100%` wrapper that expands past the
          fixed rail width and clips Ticket Details — same bug fixed on admin
          TicketDetailSheet. */}
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className="box-border min-w-0 max-w-full space-y-6 p-4">
        {/* Client Info Section */}
        <div className="min-w-0 space-y-3">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <User className="h-3.5 w-3.5 shrink-0" />
            {isAdmin ? "Client Information" : shouldShowRequester ? "Requester & Account" : "My Account"}
          </h3>
          
          <div className="min-w-0 space-y-3 rounded-lg border border-border bg-background p-3 shadow-sm">
            {shouldShowRequester && (requesterName || requesterEmail) && (
              <div className="min-w-0 space-y-1">
                <div className="flex min-w-0 items-center gap-2 text-sm font-medium">
                  <User className="h-4 w-4 shrink-0 text-primary/70" />
                  <span className="min-w-0 break-words">{requesterName}</span>
                </div>
                {requesterEmail && (
                  <div className="min-w-0 break-all pl-6 text-xs text-muted-foreground" title={requesterEmail}>
                    {requesterEmail}
                  </div>
                )}
                <Separator className="my-2" />
              </div>
            )}

            {shouldShowRequester && (ticket.organization_id || ticket.organization_name || ticket.organization_slug) && (
              <div className="min-w-0 space-y-1">
                <div className="flex min-w-0 items-center gap-2 text-sm font-medium">
                  <Shield className="h-4 w-4 shrink-0 text-primary/70" />
                  <span className="min-w-0 break-words">
                    {organizationLabel}
                  </span>
                </div>
                {ticket.organization_id && (
                  <div className="min-w-0 space-y-1 pl-6">
                    <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">
                      Organization ID
                    </span>
                    <div className="flex min-w-0 items-center gap-2">
                      <div
                        className="min-w-0 flex-1 break-all rounded bg-muted/50 p-1.5 font-mono text-xs select-all"
                        title={ticket.organization_id}
                      >
                        {ticket.organization_id}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0"
                        onClick={() => void handleCopy(ticket.organization_id!, "Organization ID")}
                        aria-label="Copy organization ID"
                        title="Copy organization ID"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
                <Separator className="my-2" />
              </div>
            )}
            
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Wallet Balance</span>
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-primary/70" />
                <span className={cn(
                  "text-lg font-bold tabular-nums",
                  (walletBalance || 0) < 0 ? "text-destructive" : "text-foreground"
                )}>
                  {walletBalance !== undefined && walletBalance !== null 
                    ? formatCurrency(walletBalance) 
                    : "—"}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Assignment & Escalation Section (admin only) */}
        {isAdmin && (
          <div className="min-w-0 space-y-3">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <UserCog className="h-3.5 w-3.5 shrink-0" />
              Assignment
            </h3>

            <div className="min-w-0 space-y-3 rounded-lg border border-border bg-background p-3 shadow-sm">
              <div className="space-y-1.5">
                <span className="text-xs text-muted-foreground">Assigned to</span>
                {onAssigneeChange ? (
                  <Select
                    value={ticket.assigned_to || "unassigned"}
                    onValueChange={(value) =>
                      onAssigneeChange(value === "unassigned" ? null : value)
                    }
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="unassigned">Unassigned</SelectItem>
                      {(assignableMembers || []).map((member) => (
                        <SelectItem key={member.userId} value={member.userId}>
                          {member.userName || member.userEmail || member.userId}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="text-sm font-medium text-foreground">
                    {ticket.assignee?.name || ticket.assignee?.email || "Unassigned"}
                  </p>
                )}
              </div>

              {onEscalateToggle && (
                <>
                  <Separator />
                  <Button
                    type="button"
                    variant={ticket.escalated ? "destructive" : "outline"}
                    size="sm"
                    className="h-8 w-full justify-center gap-1.5"
                    onClick={() => onEscalateToggle(!ticket.escalated)}
                  >
                    <Flame className="h-3.5 w-3.5" />
                    {ticket.escalated ? "Escalated — click to clear" : "Mark as escalated"}
                  </Button>
                </>
              )}
              {!onEscalateToggle && ticket.escalated && (
                <Badge variant="outline" className="gap-1 border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400">
                  <Flame className="h-3 w-3" />
                  Escalated
                </Badge>
              )}
            </div>
          </div>
        )}

        {/* Related Service Section */}
        {ticket.vps_id && (
          <div className="min-w-0 space-y-3">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Server className="h-3.5 w-3.5 shrink-0" />
              Related Service
            </h3>
            
            <div className="min-w-0 space-y-3 rounded-lg border border-border bg-background p-3 shadow-sm">
              <div className="min-w-0 space-y-2">
                <div className="flex min-w-0 items-start gap-2">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-primary/10">
                    <Server className="h-4 w-4 text-primary" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-sm font-medium leading-snug line-clamp-2">
                      {ticket.vps_label || "Unknown VPS"}
                    </div>
                    <div className="break-all font-mono text-xs text-muted-foreground">
                      ID: {ticket.vps_id}
                    </div>
                  </div>
                </div>
                
                {ticket.vps_label && (
                  <div className="flex min-w-0 items-center gap-1.5 rounded bg-muted/50 px-2 py-1 text-xs text-muted-foreground">
                    <MapPin className="h-3 w-3 shrink-0" />
                    <span className="min-w-0 break-words">{ticket.vps_label}</span>
                  </div>
                )}
              </div>

              {isAdmin && (
                <div className="flex min-w-0 flex-col gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 w-full min-w-0 justify-center"
                    asChild
                  >
                    <Link to={`/vps/${ticket.vps_id}`}>
                      <ExternalLink className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                      View
                    </Link>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 w-full min-w-0 justify-center"
                    onClick={handleSSHClick}
                  >
                    <Terminal className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                    SSH
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        {ticket.platform_server_id && (
          <div className="min-w-0 space-y-3">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Container className="h-3.5 w-3.5 shrink-0" />
              Related App Platform
            </h3>

            <div className="min-w-0 space-y-3 rounded-lg border border-border bg-background p-3 shadow-sm">
              <div className="min-w-0 space-y-2">
                <div className="flex min-w-0 items-start gap-2">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-primary/10">
                    <Container className="h-4 w-4 text-primary" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-sm font-medium leading-snug line-clamp-2">
                      {ticket.platform_server_label || "App Platform server"}
                    </div>
                    <div className="break-all font-mono text-xs text-muted-foreground">
                      ID: {ticket.platform_server_id}
                    </div>
                  </div>
                </div>

                {(ticket.platform_plan_name || ticket.platform_server_ipv4) && (
                  <div className="flex min-w-0 items-center gap-1.5 rounded bg-muted/50 px-2 py-1 text-xs text-muted-foreground">
                    <MapPin className="h-3 w-3 shrink-0" />
                    <span className="min-w-0 break-words">
                      {[ticket.platform_plan_name, ticket.platform_server_ipv4]
                        .filter((part) => Boolean(part && String(part).trim()))
                        .join(" · ")}
                    </span>
                  </div>
                )}
              </div>

              {isAdmin && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 w-full min-w-0 justify-center"
                  asChild
                >
                  <Link to={`/app-platform/${ticket.platform_server_id}`}>
                    <ExternalLink className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                    View
                  </Link>
                </Button>
              )}
            </div>
          </div>
        )}

        {ticket.hosting_subscription_id && (
          <div className="min-w-0 space-y-3">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Globe className="h-3.5 w-3.5 shrink-0" />
              Related hosting
            </h3>

            <div className="min-w-0 space-y-3 rounded-lg border border-border bg-background p-3 shadow-sm">
              <div className="min-w-0 space-y-2">
                <div className="flex min-w-0 items-start gap-2">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-primary/10">
                    <Globe className="h-4 w-4 text-primary" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-sm font-medium leading-snug line-clamp-3">
                      {[ticket.hosting_domain, ticket.hosting_plan_name]
                        .filter((part) => Boolean(part && String(part).trim()))
                        .join(" · ") || "Hosting subscription"}
                    </div>
                    <div className="break-all font-mono text-xs text-muted-foreground">
                      ID: {ticket.hosting_subscription_id}
                    </div>
                  </div>
                </div>

                {ticket.hosting_domain && (
                  <div className="flex min-w-0 items-center gap-1.5 rounded bg-muted/50 px-2 py-1 text-xs text-muted-foreground">
                    <MapPin className="h-3 w-3 shrink-0" />
                    <span className="min-w-0 break-words">{ticket.hosting_domain}</span>
                  </div>
                )}
              </div>

              {canViewHosting && (
                <Button variant="outline" size="sm" className="h-8 w-full min-w-0 justify-center" asChild>
                  <Link to={`/hosting/${ticket.hosting_subscription_id}`}>
                    <ExternalLink className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                    View hosting
                  </Link>
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Ticket Details Section */}
        <div className="min-w-0 space-y-3">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <Info className="h-3.5 w-3.5 shrink-0" />
            Ticket Details
          </h3>
          
          <div className="min-w-0 space-y-3 rounded-lg border border-border bg-background p-3 text-sm shadow-sm">
            <div className="grid min-w-0 grid-cols-2 gap-x-2 gap-y-3">
              <div className="col-span-2 min-w-0 space-y-1">
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Hash className="h-3 w-3 shrink-0" /> Ticket ID
                </span>
                <div className="select-all break-all rounded bg-muted/50 p-1.5 font-mono text-xs">
                  {ticket.id}
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-xs text-muted-foreground block">Status</span>
                <Badge
                  variant="outline"
                  className={cn(
                    "text-[10px] h-5 px-1.5 font-normal w-fit",
                    TICKET_STATUS_META[ticket.status].className
                  )}
                >
                  {TICKET_STATUS_META[ticket.status].label}
                </Badge>
              </div>

              <div className="space-y-1">
                <span className="text-xs text-muted-foreground block">Priority</span>
                {onPriorityChange ? (
                  <Select
                    value={ticket.priority}
                    onValueChange={(value) => onPriorityChange(value as TicketPriority)}
                  >
                    <SelectTrigger className="h-7 w-fit gap-1 border-none bg-transparent px-1.5 text-[10px] shadow-none [&>svg]:h-3 [&>svg]:w-3">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PRIORITY_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-[10px] h-5 px-1.5 font-normal w-fit",
                      TICKET_PRIORITY_META[ticket.priority].className
                    )}
                  >
                    {TICKET_PRIORITY_META[ticket.priority].label}
                  </Badge>
                )}
              </div>

              <div className="col-span-2 min-w-0 space-y-1">
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Tag className="h-3 w-3 shrink-0" /> Category
                </span>
                {onCategoryChange ? (
                  <Select value={ticket.category} onValueChange={(value) => onCategoryChange(value)}>
                    <SelectTrigger className="h-8 w-fit min-w-[10rem]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORY_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                      {!CATEGORY_OPTIONS.some((option) => option.value === ticket.category) && (
                        <SelectItem value={ticket.category}>
                          {ticket.category.replace("_", " ")}
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                ) : (
                  <div className="break-words font-medium capitalize">
                    {ticket.category.replace("_", " ")}
                  </div>
                )}
              </div>

              <div className="col-span-2 min-w-0 space-y-1">
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Building2 className="h-3 w-3 shrink-0" /> Department
                </span>
                {onDepartmentChange ? (
                  <Select
                    value={ticket.department_id || "__none__"}
                    onValueChange={(value) =>
                      onDepartmentChange(value === "__none__" ? null : value)
                    }
                  >
                    <SelectTrigger className="h-8 w-fit min-w-[10rem]">
                      <SelectValue placeholder="Unassigned" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Unassigned</SelectItem>
                      {(departments ?? []).map((department) => (
                        <SelectItem key={department.id} value={department.id}>
                          {department.name}
                          {!department.is_active ? " (inactive)" : ""}
                        </SelectItem>
                      ))}
                      {ticket.department_id &&
                        !(departments ?? []).some((d) => d.id === ticket.department_id) && (
                          <SelectItem value={ticket.department_id}>
                            {ticket.department_name || "Current department"}
                          </SelectItem>
                        )}
                    </SelectContent>
                  </Select>
                ) : (
                  <div className="break-words font-medium">
                    {ticket.department_name || "Unassigned"}
                  </div>
                )}
              </div>
            </div>

            <Separator />

            <div className="grid gap-2 text-xs">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
                <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                  <Calendar className="h-3 w-3 shrink-0" /> Created
                </span>
                <span className="shrink-0 text-right font-medium tabular-nums text-foreground">
                  {formatTicketDateTimeLabel(ticket.created_at)}
                </span>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
                <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                  <Clock className="h-3 w-3 shrink-0" /> Last updated
                </span>
                <span className="shrink-0 text-right font-medium tabular-nums text-foreground">
                  {formatTicketDateTimeLabel(ticket.updated_at)}
                </span>
              </div>
              {isAdmin && ticket.due_by && (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
                  <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                    <AlertTriangle className="h-3 w-3 shrink-0" /> SLA due by
                  </span>
                  <span
                    className={cn(
                      "shrink-0 text-right font-medium tabular-nums",
                      // Only a still-running SLA can read as breached; a
                      // completed ticket is judged on when it actually closed.
                      slaState.kind === "breached"
                        ? "text-destructive"
                        : "text-foreground",
                    )}
                  >
                    {formatTicketDateTimeLabel(ticket.due_by)}
                  </span>
                </div>
              )}
              {isAdmin && slaState.kind !== "none" && (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
                  <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                    <AlertTriangle className="h-3 w-3 shrink-0" /> SLA status
                  </span>
                  <span
                    className={cn(
                      "shrink-0 text-right font-medium",
                      slaState.kind === "breached"
                        ? "text-destructive"
                        : "text-foreground",
                    )}
                  >
                    {slaState.label}
                  </span>
                </div>
              )}
              {isAdmin && ticket.first_responded_at && (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
                  <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                    <Clock className="h-3 w-3 shrink-0" /> First response
                  </span>
                  <span className="shrink-0 text-right font-medium tabular-nums text-foreground">
                    {formatTicketDateTimeLabel(ticket.first_responded_at)}
                  </span>
                </div>
              )}
              {isAdmin && ticket.resolved_at && (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
                  <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                    <Clock className="h-3 w-3 shrink-0" /> Resolved at
                  </span>
                  <span className="shrink-0 text-right font-medium tabular-nums text-foreground">
                    {formatTicketDateTimeLabel(ticket.resolved_at)}
                  </span>
                </div>
              )}
              {isAdmin && ticket.closed_at && (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
                  <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                    <Clock className="h-3 w-3 shrink-0" /> Closed at
                  </span>
                  <span className="shrink-0 text-right font-medium tabular-nums text-foreground">
                    {formatTicketDateTimeLabel(ticket.closed_at)}
                  </span>
                </div>
              )}
              {isAdmin && (ticket.reopen_count ?? 0) > 0 && (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
                  <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                    <Clock className="h-3 w-3 shrink-0" /> Reopened
                  </span>
                  <span className="shrink-0 text-right font-medium tabular-nums text-foreground">
                    {ticket.reopen_count}
                    {ticket.reopen_count === 1 ? " time" : " times"}
                  </span>
                </div>
              )}
              {ticket.csat_submitted_at && (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3">
                  <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                    <Star className="h-3 w-3 shrink-0" /> CSAT
                  </span>
                  <span className="shrink-0 text-right font-medium tabular-nums text-foreground">
                    {ticket.csat_score}/5
                  </span>
                </div>
              )}
              {isAdmin && ticket.guest_access_url && (
                <div className="space-y-1 pt-1">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Link2 className="h-3 w-3 shrink-0" /> Guest return link
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 w-full justify-start gap-1.5 text-xs"
                    onClick={() =>
                      void handleCopy(ticket.guest_access_url!, "Guest return link")
                    }
                  >
                    <Copy className="h-3 w-3" />
                    Copy email-return URL
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Attachments Section */}
        {(
          <div className="min-w-0 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Paperclip className="h-3.5 w-3.5 shrink-0" />
                Attachments
              </h3>
              {onUploadAttachment && (
                <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline">
                  <Upload className="h-3 w-3" />
                  Upload
                  <input
                    type="file"
                    accept={TICKET_ATTACHMENT_ACCEPT}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) onUploadAttachment(file);
                      e.target.value = "";
                    }}
                  />
                </label>
              )}
            </div>

            <div className="min-w-0 space-y-2 rounded-lg border border-border bg-background p-3 shadow-sm">
              {(attachments || []).length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {isAdmin || onUploadAttachment
                    ? "No files attached."
                    : "No files from support yet. Paste logs as text in your reply — customer uploads are disabled."}
                </p>
              ) : (
                (attachments || []).map((attachment) => (
                  <div
                    key={attachment.id}
                    className="flex min-w-0 items-center gap-2 rounded border border-border/60 bg-muted/20 p-2"
                  >
                    <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <div className="truncate text-xs font-medium" title={attachment.file_name}>
                          {attachment.file_name}
                        </div>
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {attachment.size_bytes
                          ? `${(attachment.size_bytes / 1024).toFixed(1)} KB`
                          : ""}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0"
                      asChild
                      title="View inline"
                    >
                      <a
                        href={buildApiUrl(`${isAdmin ? "/api/admin/tickets" : "/api/support/tickets"}/${ticket.id}/attachments/${attachment.id}?disposition=inline`)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </a>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0"
                      asChild
                      title="Download"
                    >
                      <a
                        href={buildApiUrl(`${isAdmin ? "/api/admin/tickets" : "/api/support/tickets"}/${ticket.id}/attachments/${attachment.id}`)}
                        download
                      >
                        <Download className="h-3.5 w-3.5" />
                      </a>
                    </Button>
                    {/* FM3: only offer delete on attachments the viewer uploaded
                        (admins keep their own always-on admin delete handler). */}
                    {onDeleteAttachment &&
                      (isAdmin ||
                        (attachment.uploaded_by_email ?? null) ===
                          (currentViewerEmail ?? null)) && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0 text-destructive hover:text-destructive"
                        onClick={() => onDeleteAttachment(attachment.id)}
                        title="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
        </div>
      </div>
    </div>

    {/* SSH Console Dialog */}
    <Dialog open={isSSHOpen} onOpenChange={setIsSSHOpen}>
      <DialogContent className="flex h-[80vh] max-h-[90dvh] w-full max-w-[90vw] sm:max-w-[90vw] flex-col gap-0 border-border bg-background p-0">
        <DialogHeader className="px-4 py-2 border-b border-border/20 bg-muted/10 shrink-0">
          <DialogTitle className="text-sm font-mono flex items-center gap-2 text-foreground">
            <Terminal className="h-4 w-4" />
            SSH Console{" "}
            {ticket.vps_id && (
              <span className="opacity-50">:: {ticket.vps_id}</span>
            )}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Browser-based SSH terminal for the VPS linked to this support ticket.
          </DialogDescription>
        </DialogHeader>
        <div className="flex-1 overflow-hidden relative bg-background">
          {isSSHOpen && ticket.vps_id && (
            <Suspense fallback={<div className="flex items-center justify-center h-full text-muted-foreground text-sm">Loading terminal…</div>}>
              <LazySSHTerminal
                instanceId={ticket.vps_id}
                fitContainer={true}
              />
            </Suspense>
          )}
        </div>
      </DialogContent>
    </Dialog>
  </>
  );
};
