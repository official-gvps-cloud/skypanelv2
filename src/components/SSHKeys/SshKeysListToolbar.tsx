import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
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

export interface SshKeysListFilterState {
  searchTerm: string;
  searchOperator: string;
}

export const DEFAULT_SSH_KEYS_LIST_FILTERS: SshKeysListFilterState = {
  searchTerm: "",
  searchOperator: "contains",
};

interface SshKeysListToolbarProps {
  filters: SshKeysListFilterState;
  onFiltersChange: (next: SshKeysListFilterState) => void;
  onAdd: () => void;
}

function filtersFromState(state: SshKeysListFilterState): Filter[] {
  if (!state.searchTerm.trim()) return [];
  return [
    createFilter("q", state.searchOperator || "contains", [state.searchTerm]),
  ];
}

function stateFromFilters(filters: Filter[]): SshKeysListFilterState {
  const search = filters.find((f) => f.field === "q");
  return {
    searchTerm:
      typeof search?.values[0] === "string" ? search.values[0] : "",
    searchOperator: search?.operator || "contains",
  };
}

export function SshKeysListToolbar({
  filters: filterState,
  onFiltersChange,
  onAdd,
}: SshKeysListToolbarProps) {
  const [filters, setFilters] = useState<Filter[]>(() =>
    filtersFromState(filterState),
  );

  const filterKey = `${filterState.searchTerm}:${filterState.searchOperator}`;
  const prevKeyRef = useRef(filterKey);

  const fields: FilterFieldConfig[] = useMemo(
    () => [
      {
        key: "q",
        label: "Search",
        icon: <SearchIcon className="size-3.5" />,
        type: "text",
        className: "w-56",
        placeholder: "Key name or fingerprint...",
        defaultOperator: "contains",
        operators: [
          { value: "contains", label: "contains" },
          { value: "not_contains", label: "does not contain" },
          { value: "starts_with", label: "starts with" },
          { value: "ends_with", label: "ends with" },
          { value: "is", label: "is exactly" },
        ],
      },
    ],
    [],
  );

  const handleChange = useCallback(
    (next: Filter[]) => {
      setFilters(next);
      const nextState = stateFromFilters(next);
      prevKeyRef.current = `${nextState.searchTerm}:${nextState.searchOperator}`;
      onFiltersChange(nextState);
    },
    [onFiltersChange],
  );

  const clearAll = useCallback(() => {
    setFilters([]);
    const nextState = { ...DEFAULT_SSH_KEYS_LIST_FILTERS };
    prevKeyRef.current = `${nextState.searchTerm}:${nextState.searchOperator}`;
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
              <Button variant="outline" size="sm" aria-label="Filter SSH keys">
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
        onClick={onAdd}
      >
        <Plus className="mr-2 h-4 w-4" />
        Add SSH Key
      </Button>
    </div>
  );
}
