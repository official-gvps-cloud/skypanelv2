import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIcon,
  FlagIcon,
  FunnelXIcon,
  ListFilterIcon,
  Plus,
  SearchIcon,
  TagsIcon,
} from "lucide-react";

import {
  createFilter,
  Filters,
  type Filter,
  type FilterFieldConfig,
} from "@/components/reui/filters";
import { Button } from "@/components/ui/button";
import {
  TICKET_PRIORITY_META,
  TICKET_STATUS_FILTER_OPTIONS,
  type TicketStatusFilter,
} from "@/components/support/shared/constants";
import type { TicketPriority } from "@/types/support";

export interface SupportListFilterState {
  search: string;
  status: TicketStatusFilter;
  priority: "all" | TicketPriority;
  category: string;
}

interface SupportListToolbarProps {
  filters: SupportListFilterState;
  categoryOptions: string[];
  onFiltersChange: (next: SupportListFilterState) => void;
  onNewTicket: () => void;
}

function filtersFromState(state: SupportListFilterState): Filter[] {
  const next: Filter[] = [];

  if (state.search.trim()) {
    next.push(createFilter("q", "contains", [state.search]));
  }
  if (state.status !== "all") {
    next.push(createFilter("status", "is", [state.status]));
  }
  if (state.priority !== "all") {
    next.push(createFilter("priority", "is", [state.priority]));
  }
  if (state.category !== "all") {
    next.push(createFilter("category", "is", [state.category]));
  }

  return next;
}

function stateFromFilters(filters: Filter[]): SupportListFilterState {
  const search = filters.find((filter) => filter.field === "q");
  const status = filters.find((filter) => filter.field === "status");
  const priority = filters.find((filter) => filter.field === "priority");
  const category = filters.find((filter) => filter.field === "category");

  return {
    search: typeof search?.values[0] === "string" ? search.values[0] : "",
    status:
      typeof status?.values[0] === "string"
        ? (status.values[0] as TicketStatusFilter)
        : "all",
    priority:
      typeof priority?.values[0] === "string"
        ? (priority.values[0] as TicketPriority)
        : "all",
    category:
      typeof category?.values[0] === "string" ? category.values[0] : "all",
  };
}

export function SupportListToolbar({
  filters: filterState,
  categoryOptions,
  onFiltersChange,
  onNewTicket,
}: SupportListToolbarProps) {
  const [filters, setFilters] = useState<Filter[]>(() =>
    filtersFromState(filterState),
  );

  const fields: FilterFieldConfig[] = useMemo(
    () => [
      {
        key: "q",
        label: "Search",
        icon: <SearchIcon className="size-3.5" />,
        type: "text",
        className: "w-56",
        placeholder: "Subject or ticket ID...",
        operators: [{ value: "contains", label: "contains" }],
      },
      {
        key: "status",
        label: "Status",
        icon: <ActivityIcon className="size-3.5" />,
        type: "select",
        searchable: false,
        className: "w-[170px]",
        operators: [{ value: "is", label: "is" }],
        options: TICKET_STATUS_FILTER_OPTIONS.filter(
          (option) => option.value !== "all",
        ).map((option) => ({
          value: option.value,
          label: option.label,
        })),
      },
      {
        key: "priority",
        label: "Priority",
        icon: <FlagIcon className="size-3.5" />,
        type: "select",
        searchable: false,
        className: "w-[160px]",
        operators: [{ value: "is", label: "is" }],
        options: (Object.keys(TICKET_PRIORITY_META) as TicketPriority[]).map(
          (priority) => ({
            value: priority,
            label: TICKET_PRIORITY_META[priority].label,
          }),
        ),
      },
      {
        key: "category",
        label: "Category",
        icon: <TagsIcon className="size-3.5" />,
        type: "select",
        searchable: categoryOptions.length > 6,
        className: "w-[190px]",
        operators: [{ value: "is", label: "is" }],
        options: categoryOptions.map((category) => ({
          value: category,
          label: category.replace(/_/g, " "),
        })),
      },
    ],
    [categoryOptions],
  );

  const handleChange = useCallback(
    (next: Filter[]) => {
      setFilters(next);
      onFiltersChange(stateFromFilters(next));
    },
    [onFiltersChange],
  );

  const clearAll = useCallback(() => {
    setFilters([]);
    onFiltersChange({
      search: "",
      status: "all",
      priority: "all",
      category: "all",
    });
  }, [onFiltersChange]);

  const filterKey = `${filterState.search}|${filterState.status}|${filterState.priority}|${filterState.category}`;
  const previousFilterKey = useRef(filterKey);

  useEffect(() => {
    if (previousFilterKey.current === filterKey) return;
    previousFilterKey.current = filterKey;
    setFilters(filtersFromState(filterState));
  }, [filterKey, filterState]);

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
      <div className="flex flex-1 items-start gap-2.5">
        <div className="flex-1">
          <Filters
            filters={filters}
            fields={fields}
            onChange={handleChange}
            size="sm"
            allowMultiple={false}
            trigger={
              <Button variant="outline" size="sm" aria-label="Filter tickets">
                <ListFilterIcon className="size-3.5" />
                Filter
              </Button>
            }
          />
        </div>
        {filters.length > 0 && (
          <Button variant="outline" size="sm" onClick={clearAll}>
            <FunnelXIcon className="size-3.5" />
            Clear
          </Button>
        )}
      </div>

      <Button
        variant="default"
        size="sm"
        className="w-full sm:w-auto"
        onClick={onNewTicket}
      >
        <Plus className="mr-2 size-4" />
        New Ticket
      </Button>
    </div>
  );
}
