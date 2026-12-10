import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIcon,
  FunnelXIcon,
  ListFilterIcon,
  MapPinIcon,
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
import type { RegionOption } from "@/components/VPS/RegionMultiSelect";

/** Decomposed filter state the page uses for matching. Operators are honored. */
export interface VpsListFilterState {
  searchTerm: string;
  searchOperator: string;
  statusFilter: string;
  statusOperator: string;
  selectedRegionFilters: string[];
  regionOperator: string;
}

export const DEFAULT_VPS_LIST_FILTERS: VpsListFilterState = {
  searchTerm: "",
  searchOperator: "contains",
  statusFilter: "all",
  statusOperator: "is",
  selectedRegionFilters: [],
  regionOperator: "is_any_of",
};

interface VpsListToolbarProps {
  regionOptions: RegionOption[];
  filters: VpsListFilterState;
  onFiltersChange: (next: VpsListFilterState) => void;
  onLaunch: () => void;
}

const STATUS_DOT: Record<string, string> = {
  running: "bg-emerald-500",
  stopped: "bg-muted-foreground/40",
  provisioning: "bg-amber-500",
  rebooting: "bg-sky-500",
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

function filtersFromState(state: VpsListFilterState): Filter[] {
  const next: Filter[] = [];
  if (state.searchTerm.trim()) {
    next.push(
      createFilter("q", state.searchOperator || "contains", [state.searchTerm]),
    );
  }
  if (state.statusFilter !== "all") {
    next.push(
      createFilter("status", state.statusOperator || "is", [state.statusFilter]),
    );
  }
  if (state.selectedRegionFilters.length > 0) {
    next.push(
      createFilter(
        "region",
        state.regionOperator || "is_any_of",
        [...state.selectedRegionFilters],
      ),
    );
  }
  return next;
}

function stateFromFilters(filters: Filter[]): VpsListFilterState {
  const search = filters.find((f) => f.field === "q");
  const status = filters.find((f) => f.field === "status");
  const region = filters.find((f) => f.field === "region");
  return {
    searchTerm:
      typeof search?.values[0] === "string" ? search.values[0] : "",
    searchOperator: search?.operator || "contains",
    statusFilter:
      typeof status?.values[0] === "string" && status.values[0]
        ? status.values[0]
        : "all",
    statusOperator: status?.operator || "is",
    selectedRegionFilters: (region?.values ?? []).filter(
      (value): value is string => typeof value === "string",
    ),
    regionOperator: region?.operator || "is_any_of",
  };
}

// Toolbar composition adapted from @reui c-filters-7: Filters chip bar with an
// add-filter trigger + Clear, Launch CTA on the right. Filter state (values +
// operators) is owned by the page so matching can honor every operator.
export function VpsListToolbar({
  regionOptions,
  filters: filterState,
  onFiltersChange,
  onLaunch,
}: VpsListToolbarProps) {
  const [filters, setFilters] = useState<Filter[]>(() =>
    filtersFromState(filterState),
  );

  // VPS rows always have label/status/region — empty ops are noise.
  // Region is a single scalar per instance, so only any-of / not-any-of apply.
  const fields: FilterFieldConfig[] = useMemo(
    () => [
      {
        key: "q",
        label: "Search",
        icon: <SearchIcon className="size-3.5" />,
        type: "text",
        className: "w-52",
        placeholder: "Label, IP, or region",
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
        className: "w-[160px]",
        operators: [
          { value: "is", label: "is" },
          { value: "is_not", label: "is not" },
        ],
        options: [
          statusOption("running", "Running"),
          statusOption("stopped", "Stopped"),
          statusOption("provisioning", "Provisioning"),
          statusOption("rebooting", "Rebooting"),
        ],
      },
      {
        key: "region",
        label: "Region",
        icon: <MapPinIcon className="size-3.5" />,
        type: "multiselect",
        searchable: true,
        className: "w-[200px]",
        operators: [
          { value: "is_any_of", label: "is any of" },
          { value: "is_not_any_of", label: "is not any of" },
        ],
        options: regionOptions.map((region) => ({
          value: region.id,
          label: region.label,
        })),
      },
    ],
    [regionOptions],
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
    onFiltersChange({ ...DEFAULT_VPS_LIST_FILTERS });
  }, [onFiltersChange]);

  // Sync when page prunes invalid region ids (regionOptions refresh).
  const regionKey = filterState.selectedRegionFilters.join("|");
  const regionKeyRef = useRef(regionKey);
  useEffect(() => {
    if (regionKeyRef.current === regionKey) return;
    regionKeyRef.current = regionKey;
    setFilters((prev) => {
      const localRegion = prev.find((f) => f.field === "region");
      const localKey = (localRegion?.values ?? []).join("|");
      if (localKey === regionKey) return prev;
      const rest = prev.filter((f) => f.field !== "region");
      return filterState.selectedRegionFilters.length > 0
        ? [
            ...rest,
            createFilter(
              "region",
              filterState.regionOperator || "is_any_of",
              [...filterState.selectedRegionFilters],
            ),
          ]
        : rest;
    });
  }, [
    regionKey,
    filterState.selectedRegionFilters,
    filterState.regionOperator,
  ]);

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
              <Button variant="outline" size="sm" aria-label="Add filter">
                <ListFilterIcon />
                Filter
              </Button>
            }
          />
        </div>
        {filters.length > 0 && (
          <Button variant="outline" size="sm" onClick={clearAll}>
            <FunnelXIcon />
            Clear
          </Button>
        )}
      </div>
      <Button
        variant="default"
        size="sm"
        className="w-full sm:w-auto"
        onClick={onLaunch}
      >
        <Plus className="mr-2 h-4 w-4" />
        Launch VPS
      </Button>
    </div>
  );
}
