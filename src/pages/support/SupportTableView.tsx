import { useCallback, useMemo, useState } from "react";
import type { PaginationState } from "@tanstack/react-table";
import { Plus, Ticket } from "lucide-react";
import { useOutletContext } from "react-router-dom";

import {
  SupportListToolbar,
  type SupportListFilterState,
} from "@/components/support/SupportListToolbar";
import { SupportTicketsTable } from "@/components/support/SupportTicketsTable";
import { matchesStatusFilter } from "@/components/support/shared/constants";
import { IconStack } from "@/components/shared/icon-stack";
import { StatCard } from "@/components/shared/stat-card";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { useUserTickets } from "@/hooks/useSupportTickets";
import type { TicketListFilters } from "@/services/supportTicketsService";

interface SupportOutletContext {
  onNewTicket: () => void;
}

const INITIAL_FILTERS: SupportListFilterState = {
  search: "",
  status: "active",
  priority: "all",
  category: "all",
};

export default function SupportTableView() {
  const { onNewTicket } = useOutletContext<SupportOutletContext>();
  const [filters, setFilters] =
    useState<SupportListFilterState>(INITIAL_FILTERS);
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: 10,
  });

  const listFilters = useMemo<TicketListFilters>(
    () => ({
      status: filters.status,
      priority: filters.priority,
      category: filters.category === "all" ? undefined : filters.category,
      search: filters.search.trim() || undefined,
      page: pagination.pageIndex + 1,
      limit: pagination.pageSize,
    }),
    [filters, pagination],
  );

  const { data, isLoading } = useUserTickets(listFilters);
  const tickets = useMemo(() => data?.tickets ?? [], [data]);
  const totalItems = data?.pagination.total ?? 0;

  // This stable, unfiltered query supplies category facets and overview stats
  // without changing the table's existing server-side filtering/pagination.
  const { data: allTicketData, isLoading: isOverviewLoading } = useUserTickets({
    status: "all",
    limit: 100,
  });
  const allTickets = useMemo(
    () => allTicketData?.tickets ?? [],
    [allTicketData],
  );
  const allTicketsTotal = allTicketData?.pagination.total ?? 0;

  const categoryOptions = useMemo(
    () =>
      Array.from(new Set(allTickets.map((ticket) => ticket.category))).sort(),
    [allTickets],
  );

  const stats = useMemo(() => {
    const open = allTickets.filter((ticket) =>
      matchesStatusFilter(ticket.status, "active"),
    ).length;
    const pending = allTickets.filter(
      (ticket) =>
        matchesStatusFilter(ticket.status, "active") &&
        !ticket.has_staff_reply,
    ).length;
    const resolved = allTickets.filter(
      (ticket) => ticket.status === "resolved",
    ).length;

    return [
      {
        title: "Open",
        value: open,
        context: "Open or in-progress tickets",
      },
      {
        title: "Pending",
        value: pending,
        context: "Awaiting a staff reply",
      },
      {
        title: "Resolved",
        value: resolved,
        context: "Tickets marked resolved",
      },
      {
        title: "Total",
        value: allTicketsTotal,
        context: "All support tickets",
      },
    ];
  }, [allTickets, allTicketsTotal]);

  const handleFiltersChange = useCallback(
    (next: SupportListFilterState) => {
      setFilters(next);
      setPagination((current) => ({ ...current, pageIndex: 0 }));
    },
    [],
  );

  const hasNoTickets =
    !isOverviewLoading && allTicketData !== undefined && allTicketsTotal === 0;

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4 sm:p-6 lg:gap-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <StatCard
            key={stat.title}
            title={stat.title}
            value={stat.value}
            context={stat.context}
          />
        ))}
      </div>

      <SupportListToolbar
        filters={filters}
        categoryOptions={categoryOptions}
        onFiltersChange={handleFiltersChange}
        onNewTicket={onNewTicket}
      />

      {hasNoTickets ? (
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-14 ring-1 ring-foreground/10">
          <EmptyHeader>
            <EmptyMedia>
              <IconStack
                aria-hidden="true"
                className="h-24 w-22 text-primary"
              >
                <Ticket className="size-5 text-primary" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>No support tickets yet</EmptyTitle>
            <EmptyDescription>
              Create your first ticket when you need help from our support
              team.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={onNewTicket}>
              <Plus className="mr-2 size-4" />
              New Ticket
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <SupportTicketsTable
          tickets={tickets}
          totalItems={totalItems}
          isLoading={isLoading}
          pagination={pagination}
          onPaginationChange={setPagination}
        />
      )}
    </div>
  );
}
