import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FunnelXIcon,
  HashIcon,
  Link2Icon,
  ListFilterIcon,
  SearchIcon,
  ServerIcon,
  ShieldIcon,
} from "lucide-react";

import {
  createFilter,
  Filters,
  type Filter,
  type FilterFieldConfig,
} from "@/components/reui/filters";
import { Button } from "@/components/ui/button";

export interface FirewallsListFilterState {
  searchTerm: string;
  searchOperator: string;
  statusFilter: "all" | "enabled" | "disabled";
  statusOperator: string;
  attachmentFilter: "all" | "attached" | "unattached";
  attachmentOperator: string;
  selectedServerFilters: string[];
  serverOperator: string;
  selectedPortFilters: string[];
  portOperator: string;
}

export const DEFAULT_FIREWALLS_LIST_FILTERS: FirewallsListFilterState = {
  searchTerm: "",
  searchOperator: "contains",
  statusFilter: "all",
  statusOperator: "is",
  attachmentFilter: "all",
  attachmentOperator: "is",
  selectedServerFilters: [],
  serverOperator: "is_any_of",
  selectedPortFilters: [],
  portOperator: "is_any_of",
};

interface FirewallsListToolbarProps {
  filters: FirewallsListFilterState;
  onFiltersChange: (next: FirewallsListFilterState) => void;
  onCreate: () => void;
  serverOptions: Array<{ value: string; label: string }>;
  portOptions: Array<{ value: string; label: string }>;
}

function filtersFromState(state: FirewallsListFilterState): Filter[] {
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
  if (state.attachmentFilter !== "all") {
    next.push(
      createFilter(
        "attachment",
        state.attachmentOperator || "is",
        [state.attachmentFilter],
      ),
    );
  }
  if (state.selectedServerFilters.length > 0) {
    next.push(
      createFilter(
        "server",
        state.serverOperator || "is_any_of",
        [...state.selectedServerFilters],
      ),
    );
  }
  if (state.selectedPortFilters.length > 0) {
    next.push(
      createFilter(
        "port",
        state.portOperator || "is_any_of",
        [...state.selectedPortFilters],
      ),
    );
  }
  return next;
}

function stateFromFilters(filters: Filter[]): FirewallsListFilterState {
  const search = filters.find((f) => f.field === "q");
  const status = filters.find((f) => f.field === "status");
  const attachment = filters.find((f) => f.field === "attachment");
  const server = filters.find((f) => f.field === "server");
  const port = filters.find((f) => f.field === "port");
  const statusValue =
    typeof status?.values[0] === "string" ? status.values[0] : "all";
  const attachmentValue =
    typeof attachment?.values[0] === "string" ? attachment.values[0] : "all";
  return {
    searchTerm: typeof search?.values[0] === "string" ? search.values[0] : "",
    searchOperator: search?.operator || "contains",
    statusFilter:
      statusValue === "enabled" || statusValue === "disabled"
        ? statusValue
        : "all",
    statusOperator: status?.operator || "is",
    attachmentFilter:
      attachmentValue === "attached" || attachmentValue === "unattached"
        ? attachmentValue
        : "all",
    attachmentOperator: attachment?.operator || "is",
    selectedServerFilters: (server?.values ?? []).filter(
      (value): value is string => typeof value === "string",
    ),
    serverOperator: server?.operator || "is_any_of",
    selectedPortFilters: (port?.values ?? []).filter(
      (value): value is string => typeof value === "string",
    ),
    portOperator: port?.operator || "is_any_of",
  };
}

export function FirewallsListToolbar({
  filters: filterState,
  onFiltersChange,
  onCreate,
  serverOptions,
  portOptions,
}: FirewallsListToolbarProps) {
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
        placeholder: "Label or server...",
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
        icon: <ShieldIcon className="size-3.5" />,
        type: "select",
        searchable: false,
        className: "w-[170px]",
        operators: [
          { value: "is", label: "is" },
          { value: "is_not", label: "is not" },
        ],
        options: [
          { value: "enabled", label: "Enabled" },
          { value: "disabled", label: "Disabled" },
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
          { value: "attached", label: "Attached" },
          { value: "unattached", label: "Unattached" },
        ],
      },
      {
        key: "server",
        label: "Server",
        icon: <ServerIcon className="size-3.5" />,
        type: "multiselect",
        searchable: true,
        className: "w-[220px]",
        operators: [
          { value: "is_any_of", label: "is any of" },
          { value: "is_not_any_of", label: "is not any of" },
        ],
        options: serverOptions,
      },
      {
        key: "port",
        label: "Port",
        icon: <HashIcon className="size-3.5" />,
        type: "multiselect",
        searchable: true,
        className: "w-[200px]",
        operators: [
          { value: "is_any_of", label: "is any of" },
          { value: "is_not_any_of", label: "is not any of" },
        ],
        options: portOptions,
      },
    ],
    [serverOptions, portOptions],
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
    onFiltersChange({ ...DEFAULT_FIREWALLS_LIST_FILTERS });
  }, [onFiltersChange]);

  const filterKey = `${filterState.searchTerm}:${filterState.searchOperator}:${filterState.statusFilter}:${filterState.statusOperator}:${filterState.attachmentFilter}:${filterState.attachmentOperator}:${filterState.selectedServerFilters.join("|")}:${filterState.serverOperator}:${filterState.selectedPortFilters.join("|")}:${filterState.portOperator}`;
  const prevKeyRef = useRef(filterKey);

  useEffect(() => {
    if (prevKeyRef.current === filterKey) return;
    prevKeyRef.current = filterKey;
    setFilters(filtersFromState(filterState));
  }, [filterKey, filterState]);

  // Sync when the page prunes invalid server/port ids (options refresh).
  const serverKey = filterState.selectedServerFilters.join("|");
  const portKey = filterState.selectedPortFilters.join("|");
  const prevKeysRef = useRef({ serverKey, portKey });
  useEffect(() => {
    const prev = prevKeysRef.current;
    if (prev.serverKey === serverKey && prev.portKey === portKey) return;
    prevKeysRef.current = { serverKey, portKey };
    setFilters((prevFilters) => {
      let next = prevFilters;
      for (const [field, key] of [
        ["server", serverKey] as const,
        ["port", portKey] as const,
      ]) {
        const local = next.find((f) => f.field === field);
        const localKey = (local?.values ?? []).join("|");
        if (localKey === key) continue;
        const rest = next.filter((f) => f.field !== field);
        const values = key ? key.split("|") : [];
        next =
          values.length > 0
            ? [...rest, createFilter(field, "is_any_of", values)]
            : rest;
      }
      return next;
    });
  }, [serverKey, portKey]);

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
              <Button variant="outline" size="sm" aria-label="Filter firewalls">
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
      <Button variant="default" size="sm" className="w-full sm:w-auto" onClick={onCreate}>
        Create firewall
      </Button>
    </div>
  );
}
