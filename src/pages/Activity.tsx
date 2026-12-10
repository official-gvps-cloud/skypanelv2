import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { Download, FunnelXIcon, ListFilterIcon } from 'lucide-react';
import { RiInformationLine } from '@remixicon/react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue, selectItems } from '@/components/ui/select';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import Pagination from '@/components/ui/Pagination';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { apiClient, buildApiUrl } from '@/lib/api';
import { useHostingStatus, useVpsProductStatus } from '@/hooks/useHosting';
import { TerminalPageHeader, TerminalPanel } from '@/components/terminal';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { IconStack } from '@/components/shared/icon-stack';
import { cn } from '@/lib/utils';
import {
  type ActivityStatus,
  activityTileTint,
  resolveActivityIcon,
} from '@/lib/activityVisuals';

interface ActivityRecord {
  id: string;
  user_id: string | null;
  user_role?: string | null;
  organization_id?: string | null;
  event_type: string;
  entity_type: string;
  entity_id?: string | null;
  message?: string | null;
  status: 'success' | 'warning' | 'error' | 'info';
  metadata?: any;
  created_at: string;
}

interface PaginationInfo {
  total: number;
  limit: number;
  offset: number;
  page: number;
  totalPages: number;
}

const ActivityPage: React.FC = () => {
  const { user: _user } = useAuth();
  const { data: hostingStatus } = useHostingStatus();
  const hostingEnabled = hostingStatus?.enabled === true;
  const { data: vpsProductStatus } = useVpsProductStatus();
  const vpsEnabled = vpsProductStatus?.enabled === true;
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [loading, setLoading] = useState(false);
  /** Single entity/category filter; maps to the `type=` API param. The `hosting` value
   *  already expands server-side via `appendActivityEntityTypeFilter`. */
  const [category, setCategory] = useState<string>('all');
  /** Exact-match event filter; maps to the `event_type=` API param. */
  const [eventType, setEventType] = useState<string>('all');
  const [status, setStatus] = useState<string>('all');
  const [from, setFrom] = useState<Date | undefined>(undefined);
  const [to, setTo] = useState<Date | undefined>(undefined);
  const [limit, setLimit] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(false);
  const [pagination, setPagination] = useState<PaginationInfo>({
    total: 0,
    limit: 10,
    offset: 0,
    page: 1,
    totalPages: 1
  });

  const fetchActivities = async (page: number = currentPage) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (category !== 'all') params.set('type', category);
      if (eventType !== 'all') params.set('event_type', eventType);
      if (status && status !== 'all') params.set('status', status);
      if (from instanceof Date) params.set('from', from.toISOString());
      if (to instanceof Date) params.set('to', to.toISOString());
      params.set('limit', String(limit));
      params.set('offset', String((page - 1) * limit));
      const data = await apiClient.get<{ activities?: ActivityRecord[]; pagination?: PaginationInfo; error?: string }>(`/activity?${params.toString()}`);
      setActivities(data.activities || []);
      setPagination(data.pagination || {
        total: 0,
        limit: limit,
        offset: (page - 1) * limit,
        page: page,
        totalPages: 1
      });
      setCurrentPage(page);
    } catch (err) {
      console.error('Activity load error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchActivities(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reset to page 1 when filters or limit change. All deps are selection-based
  // (dropdowns / date pickers), so this never fires per keystroke.
  useEffect(() => {
    if (currentPage !== 1) {
      setCurrentPage(1);
      fetchActivities(1);
    } else {
      fetchActivities(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, eventType, status, from, to, limit]);

  // Reset category / event if the underlying product gets disabled.
  useEffect(() => {
    if (category === 'vps' && !vpsEnabled) setCategory('all');
    if (category === 'hosting' && !hostingEnabled) setCategory('all');
    if (eventType.startsWith('hosting.') && !hostingEnabled) setEventType('all');
    if (eventType.startsWith('vps.') && !vpsEnabled) setEventType('all');
    if (eventType.startsWith('volume.') && !vpsEnabled) setEventType('all');
  }, [category, eventType, vpsEnabled, hostingEnabled]);

  // --- Static option tables -------------------------------------------------
  // Friendly labels for the closed trigger. Each value is the exact string the
  // API receives (`type=` / `event_type=`), so the closed Select can show the
  // label while the request carries the raw value. `selectItems()` feeds Base
  // UI's `items` prop so the closed trigger never shows the raw value.

  const categoryOptions = [
    { value: 'all', label: 'All activity' },
    ...(vpsEnabled ? [{ value: 'vps', label: 'VPS' }] : []),
    ...(hostingEnabled ? [{ value: 'hosting', label: 'Web hosting' }] : []),
    { value: 'volumes', label: 'Block storage' },
    { value: 'api_key', label: 'API keys' },
    { value: 'support_ticket', label: 'Support tickets' },
    { value: 'ssh_key', label: 'SSH keys' },
    { value: 'user', label: 'Account & user' },
    { value: 'organization', label: 'Organizations' },
  ];
  const categoryItems = selectItems(
    categoryOptions,
    (row) => row.value,
    (row) => row.label,
  );

  const statusItems = selectItems(
    [
      { value: 'all', label: 'Any' },
      { value: 'success', label: 'Success' },
      { value: 'warning', label: 'Warning' },
      { value: 'error', label: 'Error' },
      { value: 'info', label: 'Info' },
    ],
    (row) => row.value,
    (row) => row.label,
  );

  // Grouped, curated client-facing event list. `label` is what the user sees;
  // `value` is the exact event_type sent to the API.
  const eventGroups = useMemo(() => {
    const groups: { label: string; events: { value: string; label: string }[] }[] = [
      {
        label: 'VPS',
        events: [
          { value: 'vps.create', label: 'VPS created' },
          { value: 'vps.boot', label: 'VPS booted' },
          { value: 'vps.shutdown', label: 'VPS shut down' },
          { value: 'vps.reboot', label: 'VPS rebooted' },
          { value: 'vps.resize', label: 'VPS resized' },
          { value: 'vps.rebuild', label: 'VPS rebuilt' },
          { value: 'vps.delete', label: 'VPS deleted' },
        ],
      },
      {
        label: 'Block storage',
        events: [
          { value: 'volume.created', label: 'Volume created' },
          { value: 'volume.attached', label: 'Volume attached' },
          { value: 'volume.detached', label: 'Volume detached' },
          { value: 'volume.resized', label: 'Volume resized' },
          { value: 'volume.deleted', label: 'Volume deleted' },
        ],
      },
      {
        label: 'Billing',
        events: [
          { value: 'billing.payment.completed', label: 'Payment completed' },
          { value: 'billing.payment.failed', label: 'Payment failed' },
          { value: 'billing.refund.completed', label: 'Refund issued' },
          { value: 'billing.adjustment', label: 'Balance adjusted' },
        ],
      },
      {
        label: 'Account & security',
        events: [
          { value: 'auth.login', label: 'Signed in' },
          { value: 'auth.logout', label: 'Signed out' },
          { value: 'auth.password_change', label: 'Password changed' },
          { value: 'auth.2fa.enabled', label: '2FA enabled' },
          { value: 'auth.2fa.disabled', label: '2FA disabled' },
          { value: 'auth.session_revoked', label: 'Session revoked' },
        ],
      },
      {
        label: 'API & SSH keys',
        events: [
          { value: 'api_key.create', label: 'API key created' },
          { value: 'api_key.rotate', label: 'API key rotated' },
          { value: 'api_key.revoke', label: 'API key revoked' },
          { value: 'ssh_key.create', label: 'SSH key added' },
          { value: 'ssh_key.delete', label: 'SSH key removed' },
        ],
      },
      {
        label: 'Organizations',
        events: [
          { value: 'organization.create', label: 'Organization created' },
          { value: 'organization.update', label: 'Organization updated' },
          { value: 'organization.switch', label: 'Switched organization' },
        ],
      },
    ];
    // Gate product-specific groups so a disabled product never offers its events.
    return groups.filter((g) => {
      if (g.label === 'VPS' || g.label === 'Block storage') return vpsEnabled;
      if (g.label === 'Web hosting') return hostingEnabled;
      return true;
    }).concat(
      hostingEnabled
        ? [{
            label: 'Web hosting',
            events: [
              { value: 'hosting.purchase.completed', label: 'Plan purchased' },
              { value: 'hosting.billing.completed', label: 'Hosting billed' },
              { value: 'hosting.cancel.completed', label: 'Plan cancelled' },
              { value: 'service.request.created', label: 'Service request filed' },
              { value: 'service.request.approved', label: 'Service request approved' },
              { value: 'service.request.rejected', label: 'Service request rejected' },
            ],
          }]
        : [],
    );
  }, [vpsEnabled, hostingEnabled]);

  // Flat value→label map so the closed event trigger shows the friendly label.
  const eventItems = useMemo(
    () => selectItems(
      eventGroups.flatMap((g) => g.events),
      (row) => row.value,
      (row) => row.label,
    ),
    [eventGroups],
  );

  const hasAdvancedFilter = eventType !== 'all' || from !== undefined || to !== undefined;
  const hasAnyFilter =
    category !== 'all' || status !== 'all' || hasAdvancedFilter;

  const clearAllFilters = () => {
    setCategory('all');
    setStatus('all');
    setEventType('all');
    setFrom(undefined);
    setTo(undefined);
  };

  const handlePageChange = (page: number) => {
    if (page >= 1 && page <= pagination.totalPages) {
      fetchActivities(page);
    }
  };

  const handleLimitChange = (newLimit: number) => {
    setLimit(newLimit);
    setCurrentPage(1);
  };

  const exportCsv = () => {
    const params = new URLSearchParams();
    if (category !== 'all') params.set('type', category);
    if (eventType !== 'all') params.set('event_type', eventType);
    if (status && status !== 'all') params.set('status', status);
    if (from instanceof Date) params.set('from', from.toISOString());
    if (to instanceof Date) params.set('to', to.toISOString());
    const url = buildApiUrl(`/api/activity/export?${params.toString()}`);
    fetch(url, { credentials: 'include' })
      .then(async (res) => {
        const blob = await res.blob();
        const dlUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = dlUrl;
        // Use safe static filename
        a.download = 'activity_export.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(dlUrl);
      })
      .catch(err => console.error('Export error:', err));
  };

  const getStatusBadge = (s: string) => {
    const status: ActivityStatus =
      s === 'success' || s === 'warning' || s === 'error' ? s : 'info';
    const Icon = resolveActivityIcon(status, status);
    const label = status.charAt(0).toUpperCase() + status.slice(1);
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 border px-2 py-0.5 text-xs font-medium',
          activityTileTint[status],
        )}
      >
        <Icon className="size-3.5" aria-hidden="true" />
        {label}
      </span>
    );
  };

  return (
    <TooltipProvider>
      <div className="space-y-6">
        {/* Page header */}
        <TerminalPageHeader
          description="Track and monitor all activities across your infrastructure, billing, and support."
          actions={
            <Button variant="outline" size="sm" onClick={exportCsv}>
              <Download data-icon="inline-start" aria-hidden="true" />
              Export CSV
            </Button>
          }
        />

        {/* Filters — primary row + collapsible advanced section. All controls
            auto-apply (the effect on [category, eventType, status, from, to, limit]
            refetches); no Apply button needed. */}
        <TerminalPanel title="FILTERS" bodyClassName="p-4 md:p-6">
          <Collapsible
            open={advancedOpen}
            onOpenChange={setAdvancedOpen}
            className="space-y-4"
          >
            {/* Primary row — single grid of three labeled columns. Each column
                has the identical shape (Label + space-y-2 gap + h-8 control),
                so the labels form a clean line across the top and the controls
                form a clean line below. No items-end / spacer hacks needed. */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,auto)_auto] sm:items-start">
              <div className="space-y-2">
                <Label htmlFor="activity-category">Category</Label>
                <Select
                  value={category}
                  onValueChange={setCategory}
                  items={categoryItems}
                >
                  <SelectTrigger id="activity-category" className="w-full">
                    <SelectValue placeholder="All activity" />
                  </SelectTrigger>
                  <SelectContent>
                    {categoryOptions.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="status">Status</Label>
                <Select value={status} onValueChange={setStatus} items={statusItems}>
                  <SelectTrigger id="status" className="w-full sm:w-40">
                    <SelectValue placeholder="Any status" />
                  </SelectTrigger>
                  <SelectContent>
                    {statusItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Actions</Label>
                <div className="flex flex-wrap items-center gap-2">
                  {hasAnyFilter && (
                    <Button variant="outline" className="w-full sm:w-auto" onClick={clearAllFilters}>
                      <FunnelXIcon className="size-4" />
                      Clear
                    </Button>
                  )}
                  <CollapsibleTrigger asChild>
                    <Button variant="outline" className="w-full sm:w-auto">
                      <ListFilterIcon className="size-4" />
                      {advancedOpen ? 'Fewer filters' : 'More filters'}
                      {hasAdvancedFilter && (
                        <Badge variant="secondary" className="ml-1 h-5 px-1.5 text-xs">
                          {[
                            eventType !== 'all',
                            from !== undefined,
                            to !== undefined,
                          ].filter(Boolean).length}
                        </Badge>
                      )}
                    </Button>
                  </CollapsibleTrigger>
                </div>
              </div>
            </div>

            {/* Advanced: exact event + date range. Hidden by default. */}
            <CollapsibleContent>
              <div className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="event-type">Event</Label>
                  <Select
                    value={eventType}
                    onValueChange={setEventType}
                    items={eventItems}
                  >
                    <SelectTrigger id="event-type" className="w-full">
                      <SelectValue placeholder="Any event" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Any event</SelectItem>
                      {eventGroups.map((group) => (
                        <SelectGroup key={group.label}>
                          <SelectLabel>{group.label}</SelectLabel>
                          {group.events.map((ev) => (
                            <SelectItem key={ev.value} value={ev.value}>
                              {ev.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="from-date">From date</Label>
                  <DatePicker
                    date={from}
                    onDateChange={setFrom}
                    placeholder="Select start date"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="to-date">To date</Label>
                  <DatePicker
                    date={to}
                    onDateChange={setTo}
                    placeholder="Select end date"
                  />
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </TerminalPanel>

        {/* Activity Table */}
        <TerminalPanel title="ACTIVITY RECORDS" bodyClassName="p-4 md:p-6">
          <div className="mb-4 flex flex-row items-center justify-between gap-3 border-b border-border pb-4">
            <p className="text-xs text-muted-foreground">
              {activities.length > 0
                ? `Showing ${activities.length} of ${pagination.total} activities`
                : 'No activities found'}
            </p>
          </div>
            {loading ? (
              <div className="space-y-4">
                <div className="grid gap-3 lg:hidden">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <Card key={i}>
                      <CardContent className="flex flex-col gap-3 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <Skeleton className="h-5 w-20" />
                          <Skeleton className="h-4 w-28" />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Skeleton className="h-5 w-16" />
                          <Skeleton className="h-4 w-32" />
                        </div>
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-3 w-40" />
                      </CardContent>
                    </Card>
                  ))}
                </div>
                <div className="hidden space-y-4 lg:block">
                  <div className="flex items-center justify-between">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-4 w-32" />
                  </div>
                  <div className="rounded-md border">
                    <div className="bg-muted/30 border-b border-border">
                      <div className="flex items-center px-6 py-3">
                        <Skeleton className="h-3 w-24 mr-16" />
                        <Skeleton className="h-3 w-20 mr-12" />
                        <Skeleton className="h-3 w-16 mr-8" />
                        <Skeleton className="h-3 w-28 mr-8" />
                        <Skeleton className="h-3 w-48 mr-8" />
                        <Skeleton className="h-5 w-16" />
                      </div>
                    </div>
                    {[1, 2, 3, 4, 5].map((i) => (
                      <div key={i} className="flex items-center px-6 py-4 border-b border-border last:border-0">
                        <Skeleton className="h-3 w-36 mr-16" />
                        <Skeleton className="h-3 w-28 mr-12" />
                        <Skeleton className="h-5 w-16 mr-8" />
                        <Skeleton className="h-3 w-32 mr-8" />
                        <Skeleton className="h-3 w-64 mr-8" />
                        <Skeleton className="h-5 w-20" />
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-between">
                    <Skeleton className="h-4 w-32" />
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-8 w-8" />
                      <Skeleton className="h-8 w-16" />
                      <Skeleton className="h-8 w-8" />
                    </div>
                  </div>
                </div>
              </div>
            ) : activities.length === 0 ? (
              <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-14 ring-1 ring-foreground/10">
                <EmptyHeader>
                  <EmptyMedia>
                    <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                      <RiInformationLine className="size-5 text-primary" />
                    </IconStack>
                  </EmptyMedia>
                  <EmptyTitle>No Activity Found</EmptyTitle>
                  <EmptyDescription>
                    Try adjusting your filters or check back later
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <>
                <div className="grid gap-3 lg:hidden">
                  {activities.map((a) => {
                    const userLabel = !a.user_id
                      ? 'System'
                      : a.user_role
                        ? `${a.user_role} (${a.user_id.substring(0, 8)}...)`
                        : `User (${a.user_id.substring(0, 8)}...)`;
                    return (
                      <Card key={a.id}>
                        <CardContent className="flex flex-col gap-3 p-4">
                          <div className="flex items-start justify-between gap-3">
                            {getStatusBadge(a.status)}
                            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                              {new Date(a.created_at).toLocaleString()}
                            </span>
                          </div>
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <Badge variant="outline">{a.entity_type}</Badge>
                            <span className="min-w-0 break-all text-sm text-muted-foreground">
                              {a.event_type}
                            </span>
                          </div>
                          <p className="text-sm text-muted-foreground break-words">
                            {a.message || '—'}
                          </p>
                          <p className="text-xs capitalize text-muted-foreground">
                            {userLabel}
                          </p>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>

                <div className="hidden lg:block">
                  <ScrollArea className="w-full whitespace-nowrap">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Time</TableHead>
                          <TableHead className="text-xs font-medium text-muted-foreground uppercase tracking-wider">User</TableHead>
                          <TableHead className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Type</TableHead>
                          <TableHead className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Event</TableHead>
                          <TableHead className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Message</TableHead>
                          <TableHead className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {activities.map(a => (
                          <TableRow key={a.id}>
                            <TableCell className="text-foreground">
                              {new Date(a.created_at).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className="cursor-help border-b border-dashed border-muted-foreground/50 pb-0.5 inline-block">
                                    {!a.user_id ? (
                                      <span>System</span>
                                    ) : a.user_role ? (
                                      <span className="capitalize">
                                        {a.user_role} ({a.user_id.substring(0, 8)}...)
                                      </span>
                                    ) : (
                                      <span>User ({a.user_id.substring(0, 8)}...)</span>
                                    )}
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p className="font-mono text-xs text-muted-foreground">ID: {a.user_id ?? "system"}</p>
                                </TooltipContent>
                              </Tooltip>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline">{a.entity_type}</Badge>
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {a.event_type}
                            </TableCell>
                            <TableCell className="max-w-md truncate whitespace-normal text-muted-foreground">
                              {a.message ? (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <div className="truncate cursor-help w-full block">
                                      {a.message}
                                    </div>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p className="max-w-[300px] break-words">
                                      {a.message}
                                    </p>
                                  </TooltipContent>
                                </Tooltip>
                              ) : (
                                '—'
                              )}
                            </TableCell>
                            <TableCell>
                              {getStatusBadge(a.status)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    <ScrollBar orientation="horizontal" />
                  </ScrollArea>
                </div>

                {/* Pagination Controls */}
                {pagination.total > 0 && (
                  <div className="mt-6">
                    <Pagination
                      currentPage={pagination.page}
                      totalItems={pagination.total}
                      itemsPerPage={pagination.limit}
                      onPageChange={handlePageChange}
                      onItemsPerPageChange={handleLimitChange}
                      itemsPerPageOptions={[10, 20, 50, 100]}
                    />
                  </div>
                )}
              </>
            )}
        </TerminalPanel>
</div>
    </TooltipProvider>
  );
};

export default ActivityPage;
