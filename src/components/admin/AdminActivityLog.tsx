import React, { useEffect, useState, useCallback, useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable, DataTableColumnHeader } from "@/components/data-table";
import { useAuth } from "@/contexts/AuthContext";
import {
  Activity as ActivityIcon,
  Filter,
  CheckCircle,
  AlertCircle,
  XCircle,
  Info,
  Building2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  selectItems,
} from "@/components/ui/select";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import Pagination from "@/components/ui/Pagination";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { IconStack } from "@/components/shared/icon-stack";
import { Skeleton } from "@/components/ui/skeleton";
import { apiClient } from "@/lib/api";

interface AdminActivityRecord {
  id: string;
  user_id: string | null;
  user_role?: string | null;
  organization_id?: string | null;
  organization_name?: string | null;
  event_type: string;
  entity_type: string;
  entity_id?: string | null;
  message?: string | null;
  status: "success" | "warning" | "error" | "info";
  metadata?: any;
  ip_address?: string | null;
  user_agent?: string | null;
  created_at: string;
}

interface PaginationInfo {
  total: number;
  limit: number;
  offset: number;
  page: number;
  totalPages: number;
}

interface Organization {
  id: string;
  name: string;
}

interface UserSearchResult {
  id: string;
  name: string;
  email: string;
}

const EMPTY_ACTIVITIES: AdminActivityRecord[] = [];

const AdminActivityLog: React.FC = () => {
  const { user: _user } = useAuth();
  const [activities, setActivities] = useState<AdminActivityRecord[]>(EMPTY_ACTIVITIES);
  const [loading, setLoading] = useState(false);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [selectedOrg, setSelectedOrg] = useState<string>("all");
  const [userSearch, setUserSearch] = useState<string>("");
  const [selectedUser, setSelectedUser] = useState<string>("all");
  const [userResults, setUserResults] = useState<UserSearchResult[]>([]);
  const [eventType, setEventType] = useState<string>("");
  const [entityType, setEntityType] = useState<string>("");
  const [status, setStatus] = useState<string>("all");
  const [from, setFrom] = useState<Date | undefined>(undefined);
  const [to, setTo] = useState<Date | undefined>(undefined);
  const [limit, setLimit] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pagination, setPagination] = useState<PaginationInfo>({
    total: 0,
    limit: 10,
    offset: 0,
    page: 1,
    totalPages: 1,
  });
  const [summary, setSummary] = useState<Array<{ type: string; status: string; count: string | number }>>([]);

  // Fetch organizations for filter dropdown
  const fetchOrganizations = useCallback(async () => {
    try {
      const data = await apiClient.get<{ organizations: Organization[] }>('/admin/organizations');
      setOrganizations(data.organizations || []);
    } catch (err) {
      console.error("Failed to fetch organizations:", err);
    }
  }, []);

  // Debounced user search
  useEffect(() => {
    const timer = setTimeout(async () => {
      if (userSearch.length >= 2) {
        try {
          const data = await apiClient.get<{ users: UserSearchResult[] }>(`/admin/users/search?q=${encodeURIComponent(userSearch)}`);
          setUserResults(data.users || []);
        } catch (err) {
          console.error("Failed to search users:", err);
        }
      } else {
        setUserResults([]);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [userSearch]);

  useEffect(() => {
    fetchOrganizations();
  }, [fetchOrganizations]);

  const fetchSummary = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (from) params.set("from", from.toISOString());
      if (to) params.set("to", to.toISOString());
      const data = await apiClient.get<{ summary: Array<{ type: string; status: string; count: string | number }> }>(
        `/admin/activity/summary${params.toString() ? `?${params.toString()}` : ""}`,
      );
      setSummary(Array.isArray(data.summary) ? data.summary : []);
    } catch (err) {
      console.error("Failed to fetch activity summary:", err);
    }
  }, [from, to]);

  const fetchActivities = async (page: number = currentPage) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedOrg && selectedOrg !== "all") params.set("organization_id", selectedOrg);
      if (selectedUser && selectedUser !== "all") params.set("user_id", selectedUser);
      if (eventType) params.set("event_type", eventType);
      if (entityType) params.set("entity_type", entityType);
      if (status && status !== "all") params.set("status", status);
      if (from instanceof Date) params.set("from", from.toISOString());
      if (to instanceof Date) params.set("to", to.toISOString());
      params.set("limit", String(limit));
      params.set("offset", String((page - 1) * limit));

      const data = await apiClient.get<{ activities: AdminActivityRecord[], pagination: PaginationInfo }>(`/admin/activity?${params.toString()}`);
      setActivities(data.activities?.length ? data.activities : EMPTY_ACTIVITIES);
      setPagination(
        data.pagination || {
          total: 0,
          limit,
          offset: (page - 1) * limit,
          page,
          totalPages: 1,
        }
      );
      setCurrentPage(page);
    } catch (err) {
      console.error("Activity load error:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchActivities(1);
    void fetchSummary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reset to page 1 when filters or limit change
  useEffect(() => {
    if (currentPage !== 1) {
      setCurrentPage(1);
      fetchActivities(1);
    } else {
      fetchActivities(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedOrg, selectedUser, eventType, entityType, status, from, to, limit]);

  const handlePageChange = (page: number) => {
    if (page >= 1 && page <= pagination.totalPages) {
      fetchActivities(page);
    }
  };

  const handleLimitChange = (newLimit: number) => {
    setLimit(newLimit);
    setCurrentPage(1);
  };

  const getStatusBadge = (s: string) => {
    switch (s) {
      case "success":
        return (
          <Badge
            variant="outline"
            className="border-green-200 text-green-700 bg-green-50 dark:border-green-900/60 dark:text-green-200 dark:bg-green-900/30"
          >
            <CheckCircle className="h-3 w-3 mr-1" />
            Success
          </Badge>
        );
      case "warning":
        return (
          <Badge
            variant="outline"
            className="border-yellow-200 text-yellow-700 bg-yellow-50 dark:border-yellow-900/60 dark:text-yellow-200 dark:bg-yellow-900/30"
          >
            <AlertCircle className="h-3 w-3 mr-1" />
            Warning
          </Badge>
        );
      case "error":
        return (
          <Badge
            variant="outline"
            className="border-red-200 text-red-700 bg-red-50 dark:border-red-900/60 dark:text-red-200 dark:bg-red-900/30"
          >
            <XCircle className="h-3 w-3 mr-1" />
            Error
          </Badge>
        );
      default:
        return (
          <Badge variant="outline" className="border-primary/20 text-primary bg-primary/5">
            <Info className="h-3 w-3 mr-1" />
            Info
          </Badge>
        );
    }
  };


  const columns = useMemo<ColumnDef<AdminActivityRecord>[]>(
    () => [
      {
        id: "time",
        accessorKey: "created_at",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Time" />,
        size: 160,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => (
          <span className="block min-w-0 max-w-full truncate text-sm">
            {new Date(row.original.created_at).toLocaleString()}
          </span>
        ),
      },
      {
        id: "organization",
        accessorKey: "organization_name",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Organization" />,
        size: 140,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) =>
          row.original.organization_name ? (
            <div className="flex min-w-0 items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 max-w-full truncate text-sm">{row.original.organization_name}</span>
            </div>
          ) : (
            <span className="text-sm text-muted-foreground">—</span>
          ),
      },
      {
        id: "user",
        accessorKey: "user_id",
        header: ({ column }) => <DataTableColumnHeader column={column} title="User" />,
        size: 130,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => {
          const a = row.original;
          return (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-block min-w-0 max-w-full cursor-help truncate border-b border-dashed border-muted-foreground/50 pb-0.5 text-sm text-muted-foreground">
                  {a.user_role ? (
                    <span className="capitalize">
                      {a.user_role} ({(a.user_id ?? "unknown").substring(0, 8)}...)
                    </span>
                  ) : (
                    <span>User ({(a.user_id ?? "unknown").substring(0, 8)}...)</span>
                  )}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                <p className="font-mono text-xs text-muted-foreground">ID: {a.user_id}</p>
              </TooltipContent>
            </Tooltip>
          );
        },
      },
      {
        id: "type",
        accessorKey: "entity_type",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Type" />,
        size: 100,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => (
          <Badge variant="outline" className="max-w-full truncate">
            {row.original.entity_type}
          </Badge>
        ),
      },
      {
        id: "event",
        accessorKey: "event_type",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Event" />,
        size: 140,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => (
          <span className="block min-w-0 max-w-full truncate text-sm text-muted-foreground">
            {row.original.event_type}
          </span>
        ),
      },
      {
        id: "message",
        accessorKey: "message",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Message" />,
        size: 220,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => {
          const message = row.original.message;
          if (!message) return <span className="text-sm text-muted-foreground">—</span>;
          return (
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="block min-w-0 max-w-full cursor-help truncate text-sm text-muted-foreground">
                  {message}
                </div>
              </TooltipTrigger>
              <TooltipContent>
                <p className="max-w-[300px] break-words">{message}</p>
              </TooltipContent>
            </Tooltip>
          );
        },
      },
      {
        id: "ip",
        accessorKey: "ip_address",
        header: ({ column }) => <DataTableColumnHeader column={column} title="IP Address" />,
        size: 150,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => {
          const ip = row.original.ip_address;
          if (!ip) return <span className="text-sm text-muted-foreground">—</span>;
          return (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="block min-w-0 max-w-full cursor-help truncate font-mono text-sm text-muted-foreground">
                  {ip}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                <p className="font-mono text-xs">{ip}</p>
              </TooltipContent>
            </Tooltip>
          );
        },
      },
      {
        id: "status",
        accessorKey: "status",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        size: 110,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => getStatusBadge(row.original.status),
      },
    ],
    [],
  );

  return (
    <TooltipProvider>
      <div className="space-y-6">
        {/* Key Metrics Grid */}
        <div className="grid gap-4 md:grid-cols-3">
          <Card className="overflow-hidden border-border">
            <CardContent className="p-6">
              <div className="flex items-start justify-between">
                <div className="space-y-2">
                  <p className="text-sm font-medium text-muted-foreground">
                    Total Events
                  </p>
                  <p className="text-3xl font-bold tracking-tight">
                    {pagination.total}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Activity records
                  </p>
                </div>
                <div className="rounded-lg bg-primary/10 p-3">
                  <ActivityIcon className="h-6 w-6 text-primary" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-l-2 border-l-primary/40">
            <CardContent className="p-6">
              <div className="flex items-start justify-between">
                <div className="space-y-2">
                  <p className="text-sm font-medium text-muted-foreground">
                    Current Page
                  </p>
                  <p className="text-3xl font-bold tracking-tight">
                    {pagination.page} / {pagination.totalPages}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Page navigation
                  </p>
                </div>
                <div className="rounded-lg bg-muted/50 p-3">
                  <Filter className="h-6 w-6 text-foreground" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-l-2 border-l-primary/40">
            <CardContent className="p-6">
              <div className="flex items-start justify-between">
                <div className="space-y-2">
                  <p className="text-sm font-medium text-muted-foreground">
                    Per Page
                  </p>
                  <p className="text-3xl font-bold tracking-tight">{limit}</p>
                  <p className="text-xs text-muted-foreground">
                    Items displayed
                  </p>
                </div>
                <div className="rounded-lg bg-muted/50 p-3">
                  <ActivityIcon className="h-6 w-6 text-foreground" />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {summary.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {summary.slice(0, 8).map((row) => (
              <Card key={`${row.type}-${row.status}`} className="border-l-2 border-l-primary/40">
                <CardHeader className="pb-2">
                  <CardDescription className="capitalize">
                    {row.type || "unknown"} · {row.status}
                  </CardDescription>
                  <CardTitle className="text-2xl">{Number(row.count).toLocaleString()}</CardTitle>
                </CardHeader>
              </Card>
            ))}
          </div>
        ) : null}

        {/* Filters */}
        <Card className="border-l-2 border-l-primary/40">
          <CardHeader>
            <CardTitle>Filters</CardTitle>
            <CardDescription>Filter activity by organization, user, type, status, or date</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 items-end">
              <div className="space-y-2">
                <Label htmlFor="org">Organization</Label>
                <Select
                  items={[
                    { value: "all", label: "All Organizations" },
                    ...selectItems(organizations, (org) => org.id, (org) => org.name),
                  ]}
                  value={selectedOrg}
                  onValueChange={setSelectedOrg}
                >
                  <SelectTrigger id="org">
                    <SelectValue placeholder="All organizations" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Organizations</SelectItem>
                    {organizations.map((org) => (
                      <SelectItem key={org.id} value={org.id}>
                        {org.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="user">User</Label>
                <div className="relative">
                  <Input
                    id="user"
                    placeholder="Search by name/email..."
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                  />
                  {userResults.length > 0 && (
                    <div className="absolute z-10 mt-1 max-h-40 w-full overflow-auto rounded-md border bg-popover shadow-lg">
                      {userResults.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          className="w-full px-3 py-2 text-left text-sm hover:bg-muted"
                          onClick={() => {
                            setSelectedUser(u.id);
                            setUserSearch(`${u.name} (${u.email})`);
                            setUserResults([]);
                          }}
                        >
                          {u.name} ({u.email})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {selectedUser !== "all" && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-1 text-xs"
                    onClick={() => {
                      setSelectedUser("all");
                      setUserSearch("");
                    }}
                  >
                    Clear user
                  </Button>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="eventType">Event Type</Label>
                <Input
                  id="eventType"
                  value={eventType}
                  onChange={(e) => setEventType(e.target.value)}
                  placeholder="e.g. hosting.purchase.completed"
                />
              </div>

              <div className="space-y-2 xl:col-span-2">
                <Label htmlFor="entityType">Entity Type</Label>
                <div className="flex flex-wrap gap-1.5">
                  <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => setEntityType("")}>
                    Clear
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => setEntityType("hosting")}>
                    Web hosting
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => setEntityType("app_platform")}>
                    App Platform
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => setEntityType("vps")}>
                    VPS
                  </Button>
                </div>
                <Input
                  id="entityType"
                  value={entityType}
                  onChange={(e) => setEntityType(e.target.value)}
                  placeholder="hosting, app_platform, or exact entity type"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="status">Status</Label>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger id="status">
                    <SelectValue placeholder="Any status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Any</SelectItem>
                    <SelectItem value="success">Success</SelectItem>
                    <SelectItem value="warning">Warning</SelectItem>
                    <SelectItem value="error">Error</SelectItem>
                    <SelectItem value="info">Info</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>From Date</Label>
                <DatePicker date={from} onDateChange={setFrom} placeholder="Select start date" />
              </div>

              <div className="space-y-2">
                <Label>To Date</Label>
                <DatePicker date={to} onDateChange={setTo} placeholder="Select end date" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="limit">Items per page</Label>
                <Select
                  value={limit.toString()}
                  onValueChange={(value) => handleLimitChange(Number(value))}
                >
                  <SelectTrigger id="limit">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">10</SelectItem>
                    <SelectItem value="20">20</SelectItem>
                    <SelectItem value="50">50</SelectItem>
                    <SelectItem value="100">100</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="sm:col-span-2 lg:col-span-1">
                <Button onClick={() => fetchActivities(1)} className="w-full">
                  <Filter className="h-4 w-4 mr-2" /> Apply
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Activity Table */}
        <Card className="border-l-2 border-l-primary/40">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Activity Records</CardTitle>
                <CardDescription className="mt-1">
                  {activities.length > 0
                    ? `Showing ${activities.length} of ${pagination.total} activities`
                    : "No activities found"}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {loading ? (
              <div className="grid gap-3 lg:hidden">
                {[1, 2, 3, 4, 5].map((i) => (
                  <Card key={i}>
                    <CardContent className="flex flex-col gap-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <Skeleton className="h-5 w-20" />
                        <Skeleton className="h-4 w-28" />
                      </div>
                      <Skeleton className="h-4 w-48" />
                      <div className="flex flex-wrap items-center gap-2">
                        <Skeleton className="h-5 w-16" />
                        <Skeleton className="h-4 w-32" />
                      </div>
                      <Skeleton className="h-4 w-full" />
                      <Skeleton className="h-3 w-36" />
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : activities.length === 0 ? (
              <div className="lg:hidden">
                <Empty className="bg-transparent py-12">
                  <EmptyHeader>
                    <EmptyMedia>
                      <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                        <ActivityIcon className="size-5 text-primary" />
                      </IconStack>
                    </EmptyMedia>
                    <EmptyTitle>No Activity Found</EmptyTitle>
                    <EmptyDescription>
                      Try adjusting your filters or check back later
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </div>
            ) : (
              <div className="grid gap-3 lg:hidden">
                {activities.map((a) => {
                  const userLabel = a.user_role
                    ? `${a.user_role} (${(a.user_id ?? "unknown").substring(0, 8)}...)`
                    : `User (${(a.user_id ?? "unknown").substring(0, 8)}...)`;
                  return (
                    <Card key={a.id}>
                      <CardContent className="flex flex-col gap-3 p-4">
                        <div className="flex items-start justify-between gap-3">
                          {getStatusBadge(a.status)}
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                            {new Date(a.created_at).toLocaleString()}
                          </span>
                        </div>
                        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                          {a.organization_name ? (
                            <span className="inline-flex min-w-0 items-center gap-1.5">
                              <Building2 className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">{a.organization_name}</span>
                            </span>
                          ) : null}
                          <span className="capitalize">{userLabel}</span>
                        </div>
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <Badge variant="outline">{a.entity_type}</Badge>
                          <span className="min-w-0 break-all text-sm text-muted-foreground">
                            {a.event_type}
                          </span>
                        </div>
                        <p className="text-sm text-muted-foreground break-words">
                          {a.message || "—"}
                        </p>
                        {a.ip_address ? (
                          <p className="font-mono text-xs text-muted-foreground">
                            {a.ip_address}
                          </p>
                        ) : null}
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}

            <div className="hidden lg:block">
              <DataTable
                columns={columns}
                data={activities}
                isLoading={loading}
                getRowId={(row) => row.id}
                searchPlaceholder="Search message, event, user, or IP"
                getSearchText={(row) =>
                  [
                    row.message,
                    row.event_type,
                    row.entity_type,
                    row.organization_name,
                    row.ip_address,
                    row.user_id,
                  ]
                    .filter(Boolean)
                    .join(" ")
                }
                hidePagination
                emptyState={
                  <Empty className="bg-transparent py-8">
                    <EmptyHeader>
                      <EmptyMedia>
                        <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                          <ActivityIcon className="size-5 text-primary" />
                        </IconStack>
                      </EmptyMedia>
                      <EmptyTitle>No Activity Found</EmptyTitle>
                      <EmptyDescription>
                        Try adjusting your filters or check back later
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                }
              />
            </div>
            {pagination.total > 0 && (
              <Pagination
                currentPage={pagination.page}
                totalItems={pagination.total}
                itemsPerPage={pagination.limit}
                onPageChange={handlePageChange}
                onItemsPerPageChange={handleLimitChange}
                itemsPerPageOptions={[10, 20, 50, 100]}
              />
            )}
          </CardContent>
        </Card>
      </div>
    </TooltipProvider>
  );
};

export { AdminActivityLog };
