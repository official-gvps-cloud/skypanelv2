import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FunnelXIcon,
  ListFilterIcon,
  Plus,
  SearchIcon,
  ServerIcon,
} from "lucide-react";

import {
  createFilter,
  Filters,
  type Filter,
  type FilterFieldConfig,
} from "@/components/reui/filters";
import { Button } from "@/components/ui/button";

export interface ReservedIpsListFilterState {
  searchTerm: string;
  searchOperator: string;
  assignmentFilter: "all" | "assigned" | "available";
  assignmentOperator: string;
}

export const DEFAULT_RESERVED_IPS_LIST_FILTERS: ReservedIpsListFilterState = {
  searchTerm: "",
  searchOperator: "contains",
  assignmentFilter: "all",
  assignmentOperator: "is",
};

interface ReservedIpsListToolbarProps {
  filters: ReservedIpsListFilterState;
  onFiltersChange: (next: ReservedIpsListFilterState) => void;
  onReserve: () => void;
  reserveDisabled?: boolean;
}

function filtersFromState(state: ReservedIpsListFilterState): Filter[] {
  const next: Filter[] = [];
  if (state.searchTerm.trim()) {
    next.push(
      createFilter("q", state.searchOperator || "contains", [state.searchTerm]),
    );
  }
  if (state.assignmentFilter !== "all") {
    next.push(
      createFilter("assignment", state.assignmentOperator || "is", [
        state.assignmentFilter,
      ]),
    );
  }
  return next;
}

function stateFromFilters(filters: Filter[]): ReservedIpsListFilterState {
  const search = filters.find((f) => f.field === "q");
  const assignment = filters.find((f) => f.field === "assignment");
  const assignmentValue =
    typeof assignment?.values[0] === "string" ? assignment.values[0] : "all";
  return {
    searchTerm: typeof search?.values[0] === "string" ? search.values[0] : "",
    searchOperator: search?.operator || "contains",
    assignmentFilter:
      assignmentValue === "assigned" || assignmentValue === "available"
        ? assignmentValue
        : "all",
    assignmentOperator: assignment?.operator || "is",
  };
}

export function ReservedIpsListToolbar({
  filters: filterState,
  onFiltersChange,
  onReserve,
  reserveDisabled,
}: ReservedIpsListToolbarProps) {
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
        placeholder: "Address, region or VPS...",
        operators: [
          { value: "contains", label: "contains" },
          { value: "not_contains", label: "does not contain" },
          { value: "starts_with", label: "starts with" },
          { value: "ends_with", label: "ends with" },
          { value: "is", label: "is exactly" },
        ],
      },
      {
        key: "assignment",
        label: "Assignment",
        icon: <ServerIcon className="size-3.5" />,
        type: "select",
        searchable: false,
        className: "w-[170px]",
        operators: [
          { value: "is", label: "is" },
          { value: "is_not", label: "is not" },
        ],
        options: [
          { value: "assigned", label: "Assigned" },
          { value: "available", label: "Available" },
        ],
      },
    ],
    [],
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
    onFiltersChange({ ...DEFAULT_RESERVED_IPS_LIST_FILTERS });
  }, [onFiltersChange]);

  const filterKey = `${filterState.searchTerm}:${filterState.searchOperator}:${filterState.assignmentFilter}:${filterState.assignmentOperator}`;
  const prevKeyRef = useRef(filterKey);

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
              <Button variant="outline" size="sm" aria-label="Filter reserved IPs">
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
        onClick={onReserve}
        disabled={reserveDisabled}
      >
        <Plus className="mr-2 h-4 w-4" />
        Reserve IP
      </Button>
    </div>
  );
}
