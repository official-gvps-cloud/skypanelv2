import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIcon,
  FunnelXIcon,
  ListFilterIcon,
  Plus,
  SearchIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  createFilter,
  Filters,
  type Filter,
  type FilterFieldConfig,
} from "@/components/reui/filters";

export interface AppServerListFilterState {
  searchTerm: string;
  searchOperator: string;
  statusFilter: string;
  statusOperator: string;
}

export const DEFAULT_APP_SERVER_FILTERS: AppServerListFilterState = {
  searchTerm: "",
  searchOperator: "contains",
  statusFilter: "all",
  statusOperator: "is",
};

const STATUS_DOT: Record<string, string> = {
  ready: "bg-emerald-500",
  installing: "bg-sky-500",
  provisioning: "bg-sky-500",
  degraded: "bg-amber-500",
  suspended: "bg-amber-500",
};

function filtersFromState(state: AppServerListFilterState): Filter[] {
  const next: Filter[] = [];
  if (state.searchTerm.trim()) {
    next.push(createFilter("q", state.searchOperator || "contains", [state.searchTerm]));
  }
  if (state.statusFilter !== "all") {
    next.push(createFilter("status", state.statusOperator || "is", [state.statusFilter]));
  }
  return next;
}

function stateFromFilters(filters: Filter[]): AppServerListFilterState {
  const search = filters.find((f) => f.field === "q");
  const status = filters.find((f) => f.field === "status");
  return {
    searchTerm: typeof search?.values[0] === "string" ? search.values[0] : "",
    searchOperator: search?.operator || "contains",
    statusFilter: typeof status?.values[0] === "string" && status.values[0] ? status.values[0] : "all",
    statusOperator: status?.operator || "is",
  };
}

export function AppServersToolbar({
  filters: filterState,
  onFiltersChange,
  onCreate,
}: {
  filters: AppServerListFilterState;
  onFiltersChange: (next: AppServerListFilterState) => void;
  onCreate: () => void;
}) {
  const [filters, setFilters] = useState<Filter[]>(() => filtersFromState(filterState));
  const fields: FilterFieldConfig[] = useMemo(
    () => [
      {
        key: "q",
        label: "Search",
        icon: <SearchIcon className="size-3.5" />,
        type: "text",
        className: "w-64",
        placeholder: "Label, hostname, or IP…",
        operators: [
          { value: "contains", label: "contains" },
          { value: "not_contains", label: "does not contain" },
          { value: "starts_with", label: "starts with" },
          { value: "is", label: "is exactly" },
        ],
      },
      {
        key: "status",
        label: "Status",
        icon: <ActivityIcon className="size-3.5" />,
        type: "select",
        searchable: false,
        className: "w-[180px]",
        operators: [
          { value: "is", label: "is" },
          { value: "is_not", label: "is not" },
        ],
        options: [
          { value: "ready", label: "Ready", icon: <span className={`size-2 rounded-full ${STATUS_DOT.ready}`} /> },
          { value: "installing", label: "Installing", icon: <span className={`size-2 rounded-full ${STATUS_DOT.installing}`} /> },
          { value: "provisioning", label: "Provisioning", icon: <span className={`size-2 rounded-full ${STATUS_DOT.provisioning}`} /> },
          { value: "degraded", label: "Degraded", icon: <span className={`size-2 rounded-full ${STATUS_DOT.degraded}`} /> },
          { value: "suspended", label: "Suspended", icon: <span className={`size-2 rounded-full ${STATUS_DOT.suspended}`} /> },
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

  const filterKey = `${filterState.searchTerm}:${filterState.searchOperator}:${filterState.statusFilter}:${filterState.statusOperator}`;
  const prevKeyRef = useRef(filterKey);
  useEffect(() => {
    if (prevKeyRef.current === filterKey) return;
    prevKeyRef.current = filterKey;
    setFilters(filtersFromState(filterState));
  }, [filterKey, filterState]);

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
      <div className="flex flex-1 items-start gap-2.5">
        <Filters
          filters={filters}
          fields={fields}
          onChange={handleChange}
          size="sm"
          allowMultiple={false}
          trigger={
            <Button variant="outline" size="sm" aria-label="Filter servers">
              <ListFilterIcon className="size-3.5" />
              Filter
            </Button>
          }
        />
        {filters.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setFilters([]);
              onFiltersChange({ ...DEFAULT_APP_SERVER_FILTERS });
            }}
          >
            <FunnelXIcon className="size-3.5" />
            Clear
          </Button>
        )}
      </div>
      <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
        <Button size="sm" onClick={onCreate}>
          <Plus className="mr-2 h-4 w-4" />
          New server
        </Button>
      </div>
    </div>
  );
}
