import React, { useState } from "react";
import { Archive, Search, Plus, Filter, SortAsc, SortDesc } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import Pagination from "@/components/ui/Pagination";
import { SupportTicket, TicketPriority } from "@/types/support";
import { TicketListItem } from "./TicketListItem";
import {
  TICKET_PRIORITY_META,
  TICKET_STATUS_FILTER_OPTIONS,
  matchesStatusFilter,
  type TicketStatusFilter,
} from "./constants";
import { cn } from "@/lib/utils";

interface TicketListProps {
  tickets: SupportTicket[];
  selectedTicketId: string | null;
  onSelectTicket: (ticket: SupportTicket) => void;
  onCreateTicket?: () => void;
  isLoading?: boolean;
  isAdmin?: boolean;
  showCustomer?: boolean;
  title?: string;
  className?: string;
  hideHeading?: boolean;

  /**
   * Admin dashboard only: when true, `tickets` is already the current
   * server-filtered/paginated page -- skip local filter/sort and drive
   * search/status/priority/archived via the controlled props below instead.
   */
  serverMode?: boolean;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  statusValue?: TicketStatusFilter;
  onStatusFilterChange?: (value: TicketStatusFilter) => void;
  priorityValue?: "all" | TicketPriority;
  onPriorityFilterChange?: (value: "all" | TicketPriority) => void;
  showArchivedValue?: boolean;
  onShowArchivedChange?: (value: boolean) => void;
  pagination?: { page: number; limit: number; total: number };
  onPageChange?: (page: number) => void;

  /** Bulk-select mode (admin only). */
  selectable?: boolean;
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string) => void;
  bulkActionsSlot?: React.ReactNode;

  /**
   * Customer workspace only: maps a ticket id to a full-page route
   * (`/support/:id`). When provided, each row renders an "Open full page"
   * icon link.
   */
  getOpenFullPageHref?: (ticketId: string) => string;
}

export const TicketList: React.FC<TicketListProps> = ({
  tickets,
  selectedTicketId,
  onSelectTicket,
  onCreateTicket,
  isLoading = false,
  isAdmin = false,
  showCustomer = false,
  title,
  className,
  hideHeading = false,
  serverMode = false,
  searchValue,
  onSearchChange,
  statusValue,
  onStatusFilterChange,
  priorityValue,
  onPriorityFilterChange,
  showArchivedValue,
  onShowArchivedChange,
  pagination,
  onPageChange,
  selectable = false,
  selectedIds,
  onToggleSelect,
  bulkActionsSlot,
  getOpenFullPageHref,
}) => {
  const [internalSearch, setInternalSearch] = useState("");
  // "active" (open + in_progress) is the working queue and the sensible default
  // for anyone triaging tickets; "all" used to be the default, which buried live
  // tickets under resolved/closed ones.
  const [internalStatus, setInternalStatus] =
    useState<TicketStatusFilter>("active");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const showRequesterInfo = isAdmin || showCustomer;
  const resolvedTitle = title ?? (isAdmin ? "Support Inbox" : showRequesterInfo ? "Support Tickets" : "My Tickets");

  const searchQuery = searchValue !== undefined ? searchValue : internalSearch;
  const setSearchQuery = onSearchChange || setInternalSearch;
  const statusFilter = statusValue !== undefined ? statusValue : internalStatus;
  const setStatusFilter = onStatusFilterChange || setInternalStatus;

  const displayTickets = serverMode
    ? tickets
    : tickets
        .filter((ticket) => {
          const matchesStatus = matchesStatusFilter(ticket.status, statusFilter);
          const searchLower = searchQuery.toLowerCase();

          const matchesSearch =
            ticket.subject.toLowerCase().includes(searchLower) ||
            (ticket.description || ticket.message || "").toLowerCase().includes(searchLower) ||
            ticket.category.toLowerCase().includes(searchLower) ||
            (showRequesterInfo && (
              (ticket.creator?.displayName || "").toLowerCase().includes(searchLower) ||
              (ticket.creator?.email || "").toLowerCase().includes(searchLower) ||
              (ticket.organization_name || "").toLowerCase().includes(searchLower) ||
              (ticket.organization_slug || "").toLowerCase().includes(searchLower)
            ));

          return matchesStatus && matchesSearch;
        })
        .sort((a, b) => {
          const dateA = new Date(a.created_at).getTime();
          const dateB = new Date(b.created_at).getTime();
          return sortOrder === "newest" ? dateB - dateA : dateA - dateB;
        });

  // Counts are only meaningful in local mode, where `tickets` is the whole set.
  // In serverMode the array is one page, so the dropdown omits counts entirely.
  const ticketCountFor = (filter: TicketStatusFilter) =>
    tickets.filter((t) => matchesStatusFilter(t.status, filter)).length;

  return (
    <div
      className={cn(
        "flex h-full min-w-0 w-full shrink-0 flex-col bg-muted/10",
        className,
      )}
    >
      {/* Header */}
      <div className="p-4 border-b border-border bg-background sticky top-0 z-10 space-y-3">
        <div className="flex items-center justify-between">
          {!hideHeading && (
            <h2 className="text-lg font-semibold tracking-tight">
              {resolvedTitle}
              {serverMode && pagination && (
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  ({pagination.total})
                </span>
              )}
            </h2>
          )}
          <div className="flex items-center gap-1">
            {!serverMode && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setSortOrder(prev => prev === "newest" ? "oldest" : "newest")}
                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                title={`Sort by ${sortOrder === "newest" ? "oldest" : "newest"}`}
              >
                {sortOrder === "newest" ? <SortDesc className="h-4 w-4" /> : <SortAsc className="h-4 w-4" />}
              </Button>
            )}
            {onCreateTicket && (
              <Button onClick={onCreateTicket} size="sm" className="h-8 gap-1.5 px-3">
                <Plus className="h-3.5 w-3.5" />
                <span className="sr-only sm:not-sr-only sm:inline-block">New</span>
              </Button>
            )}
          </div>
        </div>

        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
          <Input
            placeholder="Search tickets..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 bg-background/50 focus:bg-background transition-colors"
          />
        </div>

        <div className="flex w-full gap-2">
          <Select
            value={statusFilter}
            onValueChange={(val) => setStatusFilter(val as TicketStatusFilter)}
          >
            <SelectTrigger className="h-9 flex-1 bg-background/50 focus:bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TICKET_STATUS_FILTER_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                  {!serverMode && (
                    <span className="opacity-70 ml-1">
                      ({ticketCountFor(option.value)})
                    </span>
                  )}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {serverMode && onPriorityFilterChange && (
            <Select
              value={priorityValue || "all"}
              onValueChange={(val) => onPriorityFilterChange(val as "all" | TicketPriority)}
            >
              <SelectTrigger className="h-9 flex-1 bg-background/50 focus:bg-background">
                <SelectValue placeholder="Priority" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Priorities</SelectItem>
                {(Object.keys(TICKET_PRIORITY_META) as TicketPriority[]).map((p) => (
                  <SelectItem key={p} value={p}>
                    {TICKET_PRIORITY_META[p].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        {serverMode && onShowArchivedChange && (
          <div className="flex items-center justify-between rounded-md border border-border/60 bg-background/50 px-3 py-1.5">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Archive className="h-3.5 w-3.5" />
              Show archived
            </span>
            <Switch checked={!!showArchivedValue} onCheckedChange={onShowArchivedChange} />
          </div>
        )}

        {selectable && bulkActionsSlot}
      </div>

      {/* List */}
      <ScrollArea className="min-h-0 min-w-0 flex-1">
        {isLoading ? (
          <div className="p-4 space-y-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="space-y-3 animate-pulse">
                <div className="h-4 bg-muted rounded w-3/4" />
                <div className="h-3 bg-muted rounded w-1/2" />
                <div className="h-3 bg-muted rounded w-1/4" />
              </div>
            ))}
          </div>
        ) : displayTickets.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 p-6 text-center text-muted-foreground">
            <Filter className="h-8 w-8 mb-3 opacity-20" />
            <p className="text-sm font-medium">No tickets found</p>
            <p className="text-xs opacity-70 mt-1">
              Try adjusting your filters or search query
            </p>
            {onCreateTicket && (
              <Button
                variant="link"
                size="sm"
                onClick={onCreateTicket}
                className="mt-2 text-primary"
              >
                Create a new ticket
              </Button>
            )}
          </div>
        ) : (
          <div className="flex min-w-0 w-full flex-col">
            {displayTickets.map((ticket) => (
              <TicketListItem
                key={ticket.id}
                ticket={ticket}
                isSelected={selectedTicketId === ticket.id}
                onClick={() => onSelectTicket(ticket)}
                showCustomer={showRequesterInfo}
                isAdmin={isAdmin}
                selectable={selectable}
                checked={selectedIds?.has(ticket.id) || false}
                onCheckedChange={() => onToggleSelect?.(ticket.id)}
                openFullPageHref={getOpenFullPageHref?.(ticket.id)}
              />
            ))}
          </div>
        )}
      </ScrollArea>

      {serverMode && pagination && pagination.total > 0 && (
        <Pagination
          currentPage={pagination.page}
          totalItems={pagination.total}
          itemsPerPage={Math.max(1, pagination.limit)}
          onPageChange={(page) => onPageChange?.(page)}
          showItemsPerPage={false}
          className="border-t border-border bg-background/50 px-3 py-2"
        />
      )}
    </div>
  );
};
