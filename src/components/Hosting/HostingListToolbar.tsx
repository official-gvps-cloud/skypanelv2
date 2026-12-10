import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ActivityIcon,
  FunnelXIcon,
  ListFilterIcon,
  Plus,
  SearchIcon,
} from "lucide-react";

import {
  createFilter,
  Filters,
  type Filter,
  type FilterFieldConfig,
} from "@/components/reui/filters";
import { Button } from "@/components/ui/button";

export interface HostingListFilterState {
  searchTerm: string;
  searchOperator: string;
  statusFilter: string;
  statusOperator: string;
}

export const DEFAULT_HOSTING_LIST_FILTERS: HostingListFilterState = {
  searchTerm: "",
  searchOperator: "contains",
  statusFilter: "active",
  statusOperator: "is",
};

interface HostingListToolbarProps {
  filters: HostingListFilterState;
  onFiltersChange: (next: HostingListFilterState) => void;
  onCreate: () => void;
  secondaryAction?: ReactNode;
}

const STATUS_DOT: Record<string, string> = {
  active: "bg-emerald-500",
  suspended: "bg-amber-500",
  provisioning: "bg-sky-500",
  error: "bg-destructive",
  cancelled: "bg-muted-foreground",
};

const statusOption = (value: string, label: string) => ({
  value,
  label,
  icon: (
    <span
      className={`size-2 rounded-full ${STATUS_DOT[value] ?? "bg-muted-foreground/40"}`}
    />
  ),
});

function filtersFromState(state: HostingListFilterState): Filter[] {
  const next: Filter[] = [];
  if (state.searchTerm.trim()) {
    next.push(
      createFilter("q", state.searchOperator || "contains", [state.searchTerm])
    );
  }
  if (state.statusFilter !== "all") {
    next.push(
      createFilter("status", state.statusOperator || "is", [state.statusFilter])
    );
  }
  return next;
}

function stateFromFilters(filters: Filter[]): HostingListFilterState {
  const search = filters.find((f) => f.field === "q");
  const status = filters.find((f) => f.field === "status");
  return {
    searchTerm:
      typeof search?.values[0] === "string" ? search.values[0] : "",
    searchOperator: search?.operator || "contains",
    statusFilter:
      typeof status?.values[0] === "string" && status.values[0]
        ? status.values[0]
        : "all",
    statusOperator: status?.operator || "is",
  };
}

export function HostingListToolbar({
  filters: filterState,
  onFiltersChange,
  onCreate,
  secondaryAction,
}: HostingListToolbarProps) {
  const [filters, setFilters] = useState<Filter[]>(() =>
    filtersFromState(filterState)
  );

  const filterKey = `${filterState.searchTerm}:${filterState.searchOperator}:${filterState.statusFilter}:${filterState.statusOperator}`;
  const prevKeyRef = useRef(filterKey);

  const fields: FilterFieldConfig[] = useMemo(
    () => [
      {
        key: "q",
        label: "Search",
        icon: <SearchIcon className="size-3.5" />,
        type: "text",
        className: "w-64",
        placeholder: "Domain, plan, or IP...",
        defaultOperator: "contains",
        operators: [
          { value: "contains", label: "contains" },
          { value: "not_contains", label: "does not contain" },
          { value: "starts_with", label: "starts with" },
          { value: "ends_with", label: "ends with" },
          { value: "is", label: "is exactly" },
        ],
      },
      {
        key: "status",
        label: "Status",
        icon: <ActivityIcon className="size-3.5" />,
        type: "select",
        searchable: false,
        className: "w-[170px]",
        operators: [
          { value: "is", label: "is" },
          { value: "is_not", label: "is not" },
        ],
        options: [
          statusOption("active", "Active"),
          statusOption("suspended", "Suspended"),
          statusOption("provisioning", "Provisioning"),
          statusOption("error", "Error"),
          statusOption("cancelled", "Cancelled"),
        ],
      },
    ],
    []
  );

  const handleChange = useCallback(
    (next: Filter[]) => {
      setFilters(next);
      const nextState = stateFromFilters(next);
      prevKeyRef.current = `${nextState.searchTerm}:${nextState.searchOperator}:${nextState.statusFilter}:${nextState.statusOperator}`;
      onFiltersChange(nextState);
    },
    [onFiltersChange]
  );

  const clearAll = useCallback(() => {
    const nextState = { ...DEFAULT_HOSTING_LIST_FILTERS };
    prevKeyRef.current = `${nextState.searchTerm}:${nextState.searchOperator}:${nextState.statusFilter}:${nextState.statusOperator}`;
    setFilters(filtersFromState(nextState));
    onFiltersChange(nextState);
  }, [onFiltersChange]);

  useEffect(() => {
    if (prevKeyRef.current === filterKey) return;
    prevKeyRef.current = filterKey;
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
              <Button variant="outline" size="sm" aria-label="Filter subscriptions">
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
      <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
        {secondaryAction}
        <Button
          variant="default"
          size="sm"
          className="w-full sm:w-auto"
          onClick={onCreate}
        >
          <Plus className="mr-2 h-4 w-4" />
          New Subscription
        </Button>
      </div>
    </div>
  );
}
