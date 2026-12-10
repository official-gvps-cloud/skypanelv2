import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FileText,
  FunnelXIcon,
  ListFilterIcon,
  Plus,
  RefreshCw,
  SearchIcon,
} from "lucide-react";

import {
  createFilter,
  Filters,
  type Filter,
  type FilterFieldConfig,
} from "@/components/reui/filters";
import { Button } from "@/components/ui/button";

export type NotesScopeFilter = "all" | "personal" | "organization";

export interface NotesListFilterState {
  searchTerm: string;
  searchOperator: string;
  scopeFilter: NotesScopeFilter;
  scopeOperator: string;
}

const DEFAULT_NOTES_LIST_FILTERS: NotesListFilterState = {
  searchTerm: "",
  searchOperator: "contains",
  scopeFilter: "all",
  scopeOperator: "is",
};

interface NotesListToolbarProps {
  filters: NotesListFilterState;
  onFiltersChange: (next: NotesListFilterState) => void;
  onCreate: () => void;
  createDisabled?: boolean;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  showScopeFilter?: boolean;
}

function filtersFromState(
  state: NotesListFilterState,
  showScopeFilter: boolean,
): Filter[] {
  const next: Filter[] = [];
  if (state.searchTerm.trim()) {
    next.push(
      createFilter("q", state.searchOperator || "contains", [state.searchTerm]),
    );
  }
  if (showScopeFilter && state.scopeFilter !== "all") {
    next.push(
      createFilter("scope", state.scopeOperator || "is", [state.scopeFilter]),
    );
  }
  return next;
}

function stateFromFilters(filters: Filter[]): NotesListFilterState {
  const search = filters.find((filter) => filter.field === "q");
  const scope = filters.find((filter) => filter.field === "scope");
  const scopeValue =
    typeof scope?.values[0] === "string" ? scope.values[0] : "all";

  return {
    searchTerm:
      typeof search?.values[0] === "string" ? search.values[0] : "",
    searchOperator: search?.operator || "contains",
    scopeFilter:
      scopeValue === "personal" || scopeValue === "organization"
        ? scopeValue
        : "all",
    scopeOperator: scope?.operator || "is",
  };
}

export function NotesListToolbar({
  filters: filterState,
  onFiltersChange,
  onCreate,
  createDisabled,
  onRefresh,
  isRefreshing = false,
  showScopeFilter = true,
}: NotesListToolbarProps) {
  const [filters, setFilters] = useState<Filter[]>(() =>
    filtersFromState(filterState, showScopeFilter),
  );

  const fields: FilterFieldConfig[] = useMemo(
    () => [
      {
        key: "q",
        label: "Search",
        icon: <SearchIcon className="size-3.5" />,
        type: "text",
        className: "w-64",
        placeholder: "Title, content, organization, or author...",
        operators: [
          { value: "contains", label: "contains" },
          { value: "not_contains", label: "does not contain" },
          { value: "starts_with", label: "starts with" },
          { value: "ends_with", label: "ends with" },
          { value: "is", label: "is exactly" },
        ],
      },
      ...(showScopeFilter
        ? [
            {
              key: "scope",
              label: "Scope",
              icon: <FileText className="size-3.5" />,
              type: "select" as const,
              searchable: false,
              className: "w-[170px]",
              operators: [
                { value: "is", label: "is" },
                { value: "is_not", label: "is not" },
              ],
              options: [
                { value: "all", label: "All" },
                { value: "personal", label: "Personal" },
                { value: "organization", label: "Organization" },
              ],
            },
          ]
        : []),
    ],
    [showScopeFilter],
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
    onFiltersChange({ ...DEFAULT_NOTES_LIST_FILTERS });
  }, [onFiltersChange]);

  const filterKey = `${filterState.searchTerm}:${filterState.searchOperator}:${filterState.scopeFilter}:${filterState.scopeOperator}:${showScopeFilter}`;
  const previousFilterKey = useRef(filterKey);

  useEffect(() => {
    if (previousFilterKey.current === filterKey) return;
    previousFilterKey.current = filterKey;
    setFilters(filtersFromState(filterState, showScopeFilter));
  }, [filterKey, filterState, showScopeFilter]);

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
              <Button variant="outline" size="sm" aria-label="Filter notes">
                <ListFilterIcon className="size-3.5" />
                Filter
              </Button>
            }
          />
        </div>
        {filters.length > 0 ? (
          <Button variant="outline" size="sm" onClick={clearAll}>
            <FunnelXIcon className="size-3.5" />
            Clear
          </Button>
        ) : null}
      </div>

      <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
        {onRefresh ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRefresh}
            disabled={isRefreshing}
          >
            <RefreshCw
              className={isRefreshing ? "size-3.5 animate-spin" : "size-3.5"}
            />
            Refresh
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          className="w-full sm:w-auto"
          onClick={onCreate}
          disabled={createDisabled}
          title={
            createDisabled
              ? "You do not have permission to create notes here"
              : "Create a new note"
          }
        >
          <Plus className="mr-2 h-4 w-4" />
          New Note
        </Button>
      </div>
    </div>
  );
}
