/**
 * Support inbox filter toolbar — ReUI Filters chip bar (mirrors VpsListToolbar / c-filters-7).
 * Maps chip state 1:1 onto admin ticket list query params.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangleIcon,
  ArchiveIcon,
  Building2Icon,
  ArrowUpDownIcon,
  FunnelXIcon,
  LifeBuoyIcon,
  ListChecksIcon,
  ListFilterIcon,
  RefreshCwIcon,
  SearchIcon,
  SignalIcon,
  UserCircle2Icon,
} from "lucide-react";

import { AutoRefreshSelect } from "@/components/admin/AutoRefreshSelect";
import {
  createFilter,
  Filters,
  type Filter,
  type FilterFieldConfig,
} from "@/components/reui/filters";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AutoRefreshInterval } from "@/hooks/useAutoRefreshInterval";
import type { TicketDepartment, TicketPriority, TicketStatus } from "@/types/support";
import type { TicketSort } from "@/hooks/useSupportTickets";

export interface InboxFilterState {
  status: TicketStatus | "all" | "active";
  priority: TicketPriority | "all";
  assignedTo: "all" | "unassigned" | "me";
  escalated: "all" | "escalated" | "not_escalated";
  archived: "active" | "archived" | "all";
  departmentId: "all" | "unassigned" | string;
  search: string;
  sort: TicketSort;
}

export const DEFAULT_INBOX_FILTERS: InboxFilterState = {
  status: "active",
  priority: "all",
  assignedTo: "all",
  escalated: "all",
  archived: "active",
  departmentId: "all",
  search: "",
  sort: "due_by_asc",
};

interface SupportInboxToolbarProps {
  filters: InboxFilterState;
  onFiltersChange: (next: InboxFilterState) => void;
  onRefresh: () => void;
  isRefreshing?: boolean;
  autoRefreshInterval: AutoRefreshInterval;
  onAutoRefreshIntervalChange: (value: AutoRefreshInterval) => void;
  bulkMode: boolean;
  onToggleBulkMode: () => void;
  onManageMacros: () => void;
  departments?: TicketDepartment[];
}

const STATUS_DOT: Record<string, string> = {
  open: "bg-sky-500",
  in_progress: "bg-amber-500",
  resolved: "bg-emerald-500",
  closed: "bg-muted-foreground/40",
};

const PRIORITY_DOT: Record<string, string> = {
  urgent: "bg-red-500",
  high: "bg-orange-500",
  medium: "bg-amber-400",
  low: "bg-muted-foreground/40",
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

const priorityOption = (value: string, label: string) => ({
  value,
  label,
  icon: (
    <span
      className={`size-2 rounded-full ${PRIORITY_DOT[value] ?? "bg-muted-foreground/40"}`}
    />
  ),
});

function filtersFromState(state: InboxFilterState): Filter[] {
  const next: Filter[] = [];
  if (state.search.trim()) {
    next.push(createFilter("q", "contains", [state.search.trim()]));
  }
  if (state.status !== "active") {
    next.push(createFilter("status", "is", [state.status]));
  }
  if (state.priority !== "all") {
    next.push(createFilter("priority", "is", [state.priority]));
  }
  if (state.assignedTo !== "all") {
    next.push(createFilter("assignee", "is", [state.assignedTo]));
  }
  if (state.escalated !== "all") {
    next.push(createFilter("escalated", "is", [state.escalated]));
  }
  // archived defaults to "active" — only surface as a chip when not default
  if (state.archived !== "active") {
    next.push(createFilter("archived", "is", [state.archived]));
  }
  if (state.departmentId !== "all") {
    next.push(createFilter("department", "is", [state.departmentId]));
  }
  return next;
}

function stateFromFilters(
  filters: Filter[],
  sort: TicketSort,
): InboxFilterState {
  const search = filters.find((f) => f.field === "q");
  const status = filters.find((f) => f.field === "status");
  const priority = filters.find((f) => f.field === "priority");
  const assignee = filters.find((f) => f.field === "assignee");
  const escalated = filters.find((f) => f.field === "escalated");
  const archived = filters.find((f) => f.field === "archived");
  const department = filters.find((f) => f.field === "department");

  const pick = (f?: Filter) =>
    typeof f?.values[0] === "string" && f.values[0] ? f.values[0] : null;

  return {
    search: pick(search) ?? "",
    status:
      (pick(status) as InboxFilterState["status"] | null) ?? "active",
    priority:
      (pick(priority) as TicketPriority | null) ?? "all",
    assignedTo:
      (pick(assignee) as InboxFilterState["assignedTo"] | null) ?? "all",
    escalated:
      (pick(escalated) as InboxFilterState["escalated"] | null) ?? "all",
    archived:
      (pick(archived) as InboxFilterState["archived"] | null) ?? "active",
    departmentId: pick(department) ?? "all",
    sort,
  };
}

export function SupportInboxToolbar({
  filters: filterState,
  onFiltersChange,
  onRefresh,
  isRefreshing,
  autoRefreshInterval,
  onAutoRefreshIntervalChange,
  bulkMode,
  onToggleBulkMode,
  onManageMacros,
  departments = [],
}: SupportInboxToolbarProps) {
  const [filters, setFilters] = useState<Filter[]>(() =>
    filtersFromState(filterState),
  );

  // Keep local chip bar in sync when parent resets filters externally.
  useEffect(() => {
    setFilters(filtersFromState(filterState));
  }, [
    filterState.search,
    filterState.status,
    filterState.priority,
    filterState.assignedTo,
    filterState.escalated,
    filterState.archived,
    filterState.departmentId,
  ]);

  const fields: FilterFieldConfig[] = useMemo(
    () => [
      {
        key: "q",
        label: "Search",
        icon: <SearchIcon className="size-3.5" />,
        type: "text",
        className: "w-56",
        placeholder: "Subject, requester, org…",
        operators: [
          { value: "contains", label: "contains" },
          { value: "is", label: "is exactly" },
        ],
      },
      {
        key: "status",
        label: "Status",
        icon: <SignalIcon className="size-3.5" />,
        type: "select",
        searchable: false,
        className: "w-[150px]",
        operators: [{ value: "is", label: "is" }],
        options: [
          statusOption("open", "Open"),
          statusOption("in_progress", "In Progress"),
          statusOption("resolved", "Resolved"),
          statusOption("closed", "Closed"),
          { value: "active", label: "Active (open + in progress)", icon: <span className={`size-2 rounded-full bg-sky-500`} /> },
        ],
      },
      {
        key: "priority",
        label: "Priority",
        icon: <AlertTriangleIcon className="size-3.5" />,
        type: "select",
        searchable: false,
        className: "w-[140px]",
        operators: [{ value: "is", label: "is" }],
        options: [
          priorityOption("urgent", "Urgent"),
          priorityOption("high", "High"),
          priorityOption("medium", "Medium"),
          priorityOption("low", "Low"),
        ],
      },
      {
        key: "assignee",
        label: "Assignee",
        icon: <UserCircle2Icon className="size-3.5" />,
        type: "select",
        searchable: false,
        className: "w-[160px]",
        operators: [{ value: "is", label: "is" }],
        options: [
          { value: "me", label: "Assigned to me" },
          { value: "unassigned", label: "Unassigned" },
        ],
      },
      {
        key: "escalated",
        label: "Escalation",
        icon: <AlertTriangleIcon className="size-3.5" />,
        type: "select",
        searchable: false,
        className: "w-[150px]",
        operators: [{ value: "is", label: "is" }],
        options: [
          { value: "escalated", label: "Escalated" },
          { value: "not_escalated", label: "Not escalated" },
        ],
      },
      {
        key: "department",
        label: "Department",
        icon: <Building2Icon className="size-3.5" />,
        type: "select",
        searchable: false,
        className: "w-[170px]",
        operators: [{ value: "is", label: "is" }],
        options: [
          { value: "unassigned", label: "Unassigned" },
          ...departments.map((department) => ({
            value: department.id,
            label: department.name,
          })),
        ],
      },
      {
        key: "archived",
        label: "Archive",
        icon: <ArchiveIcon className="size-3.5" />,
        type: "select",
        searchable: false,
        className: "w-[160px]",
        operators: [{ value: "is", label: "is" }],
        options: [
          { value: "archived", label: "Archived only" },
          { value: "all", label: "All (incl. archived)" },
        ],
      },
    ],
    [departments],
  );

  const handleChange = useCallback(
    (next: Filter[]) => {
      setFilters(next);
      onFiltersChange(stateFromFilters(next, filterState.sort));
    },
    [onFiltersChange, filterState.sort],
  );

  const clearAll = useCallback(() => {
    setFilters([]);
    onFiltersChange({ ...DEFAULT_INBOX_FILTERS, sort: filterState.sort });
  }, [onFiltersChange, filterState.sort]);

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
      <div className="flex min-w-0 flex-1 flex-col gap-2.5 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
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
        <Select
          value={filterState.sort}
          onValueChange={(v) =>
            onFiltersChange({ ...filterState, sort: v as TicketSort })
          }
        >
          <SelectTrigger size="sm" className="w-full sm:w-[170px]">
            <ArrowUpDownIcon className="mr-1.5 size-3.5 shrink-0 text-muted-foreground" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="due_by_asc">SLA due soon</SelectItem>
            <SelectItem value="priority_desc">Priority</SelectItem>
            <SelectItem value="created_at_desc">Newest</SelectItem>
            <SelectItem value="created_at_asc">Oldest</SelectItem>
            <SelectItem value="updated_at_desc">Recently updated</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <AutoRefreshSelect
          value={autoRefreshInterval}
          onValueChange={onAutoRefreshIntervalChange}
        />
        <Button
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={isRefreshing}
        >
          <RefreshCwIcon
            className={`size-3.5 ${isRefreshing ? "animate-spin" : ""}`}
          />
          Refresh
        </Button>
        <Button
          variant={bulkMode ? "default" : "outline"}
          size="sm"
          onClick={onToggleBulkMode}
        >
          <ListChecksIcon className="size-3.5" />
          {bulkMode ? "Done" : "Select"}
        </Button>
        <Button variant="outline" size="sm" onClick={onManageMacros}>
          <LifeBuoyIcon className="size-3.5" />
          Macros
        </Button>
      </div>
    </div>
  );
}
