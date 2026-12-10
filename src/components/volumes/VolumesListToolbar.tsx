import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FunnelXIcon,
  Link2Icon,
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

export interface VolumesListFilterState {
  searchTerm: string;
  searchOperator: string;
  attachmentFilter: "all" | "attached" | "detached";
  attachmentOperator: string;
}

export const DEFAULT_VOLUMES_LIST_FILTERS: VolumesListFilterState = {
  searchTerm: "",
  searchOperator: "contains",
  attachmentFilter: "all",
  attachmentOperator: "is",
};

interface VolumesListToolbarProps {
  filters: VolumesListFilterState;
  onFiltersChange: (next: VolumesListFilterState) => void;
  onCreate: () => void;
  createDisabled?: boolean;
}

const attachmentOption = (value: string, label: string) => ({
  value,
  label,
});

function filtersFromState(state: VolumesListFilterState): Filter[] {
  const next: Filter[] = [];
  if (state.searchTerm.trim()) {
    next.push(
      createFilter("q", state.searchOperator || "contains", [state.searchTerm]),
    );
  }
  if (state.attachmentFilter !== "all") {
    next.push(
      createFilter(
        "attachment",
        state.attachmentOperator || "is",
        [state.attachmentFilter],
      ),
    );
  }
  return next;
}

function stateFromFilters(filters: Filter[]): VolumesListFilterState {
  const search = filters.find((f) => f.field === "q");
  const attachment = filters.find((f) => f.field === "attachment");
  const attachmentValue =
    typeof attachment?.values[0] === "string" ? attachment.values[0] : "all";
  return {
    searchTerm:
      typeof search?.values[0] === "string" ? search.values[0] : "",
    searchOperator: search?.operator || "contains",
    attachmentFilter:
      attachmentValue === "attached" || attachmentValue === "detached"
        ? attachmentValue
        : "all",
    attachmentOperator: attachment?.operator || "is",
  };
}

export function VolumesListToolbar({
  filters: filterState,
  onFiltersChange,
  onCreate,
  createDisabled,
}: VolumesListToolbarProps) {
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
        placeholder: "Label or region...",
        operators: [
          { value: "contains", label: "contains" },
          { value: "not_contains", label: "does not contain" },
          { value: "starts_with", label: "starts with" },
          { value: "ends_with", label: "ends with" },
          { value: "is", label: "is exactly" },
        ],
      },
      {
        key: "attachment",
        label: "Attachment",
        icon: <Link2Icon className="size-3.5" />,
        type: "select",
        searchable: false,
        className: "w-[170px]",
        operators: [
          { value: "is", label: "is" },
          { value: "is_not", label: "is not" },
        ],
        options: [
          attachmentOption("attached", "Attached"),
          attachmentOption("detached", "Detached"),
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
    onFiltersChange({ ...DEFAULT_VOLUMES_LIST_FILTERS });
  }, [onFiltersChange]);

  const filterKey = `${filterState.searchTerm}:${filterState.searchOperator}:${filterState.attachmentFilter}:${filterState.attachmentOperator}`;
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
              <Button variant="outline" size="sm" aria-label="Filter volumes">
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
        onClick={onCreate}
        disabled={createDisabled}
      >
        <Plus className="mr-2 h-4 w-4" />
        Create Volume
      </Button>
    </div>
  );
}
