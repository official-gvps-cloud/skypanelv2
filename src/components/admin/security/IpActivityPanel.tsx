import { Eye, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SecurityWorkspaceFrame } from "@/components/admin/security/SecurityWorkspaceFrame";
import type { IpActivityRow, IpEventRow } from "@/components/admin/security/types";
import { formatDateTime, formatNumber } from "@/components/admin/rate-limit-monitoring/utils";

interface IpActivityPanelProps {
  ipActivitySearch: string;
  onIpActivitySearchChange: (value: string) => void;
  ipActivityHours: number;
  onIpActivityHoursChange: (hours: number) => void;
  ipActivityLoading: boolean;
  onRefresh: () => void;
  ipActivity: IpActivityRow[];
  ipActivityPage: number;
  ipActivityTotal: number;
  onIpActivityPageChange: (page: number) => void;
  selectedIpDetail: string | null;
  onSelectedIpDetailChange: (ip: string | null) => void;
  onInspectIp: (ip: string) => void;
  ipEvents: IpEventRow[];
  ipEventsLoading: boolean;
  ipEventsTotal: number;
}

export function IpActivityPanel({
  ipActivitySearch,
  onIpActivitySearchChange,
  ipActivityHours,
  onIpActivityHoursChange,
  ipActivityLoading,
  onRefresh,
  ipActivity,
  ipActivityPage,
  ipActivityTotal,
  onIpActivityPageChange,
  selectedIpDetail,
  onSelectedIpDetailChange,
  onInspectIp,
  ipEvents,
  ipEventsLoading,
  ipEventsTotal,
}: IpActivityPanelProps) {
  const pageSize = 50;
  const totalPages = Math.max(1, Math.ceil(ipActivityTotal / pageSize));

  return (
    <>
      <SecurityWorkspaceFrame
        title="All observed IPs"
        description={`Every IP seen across activity logs, login attempts, fraud checks, and rate-limit events. Showing ${ipActivityPage * pageSize + 1}–${Math.min((ipActivityPage + 1) * pageSize, ipActivityTotal)} of ${ipActivityTotal} IPs.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={String(ipActivityHours)}
              onValueChange={(value) => onIpActivityHoursChange(Number(value))}
            >
              <SelectTrigger className="w-[140px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="6">Last 6 hours</SelectItem>
                <SelectItem value="12">Last 12 hours</SelectItem>
                <SelectItem value="24">Last 24 hours</SelectItem>
                <SelectItem value="48">Last 48 hours</SelectItem>
                <SelectItem value="168">Last 7 days</SelectItem>
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="sm"
              onClick={onRefresh}
              disabled={ipActivityLoading}
            >
              <RefreshCw className={cn("mr-2 h-4 w-4", ipActivityLoading && "animate-spin")} />
              Refresh
            </Button>
          </div>
        }
      >
        <div className="space-y-4 p-4">
          <Input
            value={ipActivitySearch}
            onChange={(event) => onIpActivitySearchChange(event.target.value)}
            placeholder="Filter by IP address..."
            onKeyDown={(event) => {
              if (event.key === "Enter") onRefresh();
            }}
          />

          <div className="overflow-x-auto border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>IP</TableHead>
                  <TableHead>Users</TableHead>
                  <TableHead>Events</TableHead>
                  <TableHead>Logins</TableHead>
                  <TableHead>Rate limits</TableHead>
                  <TableHead>Fraud</TableHead>
                  <TableHead>Last seen</TableHead>
                  <TableHead>Rule</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ipActivity.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-8 text-center text-sm text-muted-foreground">
                      {ipActivityLoading ? "Loading…" : "No IP activity found for the selected period."}
                    </TableCell>
                  </TableRow>
                ) : (
                  ipActivity.map((row) => (
                    <TableRow key={row.ip}>
                      <TableCell className="font-mono text-sm">{row.ip}</TableCell>
                      <TableCell>
                        {row.users.length === 0 ? (
                          <span className="text-xs text-muted-foreground">Anonymous</span>
                        ) : (
                          <>
                            {row.users.slice(0, 2).map((user) => (
                              <div key={user.id} className="text-xs">
                                <span className="text-foreground">{user.name || user.email}</span>
                                {user.name ? (
                                  <span className="ml-1 text-muted-foreground">{user.email}</span>
                                ) : null}
                              </div>
                            ))}
                            {row.users.length > 2 ? (
                              <span className="text-xs text-muted-foreground">+{row.users.length - 2} more</span>
                            ) : null}
                          </>
                        )}
                      </TableCell>
                      <TableCell>{formatNumber(row.totalEvents)}</TableCell>
                      <TableCell>
                        {row.loginCount > 0 ? (
                          <span>
                            {row.loginCount}
                            {row.failedLoginCount > 0 ? (
                              <span className="text-destructive"> ({row.failedLoginCount} failed)</span>
                            ) : null}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {row.rateLimitCount > 0 ? (
                          <Badge variant="destructive" className="text-[11px]">
                            {row.rateLimitCount}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {row.fraudCheckCount > 0 ? (
                          <Badge variant="outline" className="text-[11px]">
                            {row.fraudCheckCount}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {row.lastSeen ? formatDateTime(row.lastSeen) : "—"}
                      </TableCell>
                      <TableCell>
                        {row.ipRuleStatus === "blocked" ? (
                          <Badge variant="destructive">Blocked</Badge>
                        ) : row.ipRuleStatus === "trusted" ? (
                          <Badge variant="secondary">Trusted</Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">None</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => onInspectIp(row.ip)}
                          disabled={selectedIpDetail === row.ip && ipEventsLoading}
                        >
                          <Eye className="mr-1 h-3 w-3" />
                          Inspect
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          {ipActivityTotal > pageSize ? (
            <div className="flex items-center justify-between">
              <Button
                variant="outline"
                size="sm"
                disabled={ipActivityPage === 0}
                onClick={() => onIpActivityPageChange(ipActivityPage - 1)}
              >
                Previous
              </Button>
              <span className="text-sm text-muted-foreground">
                Page {ipActivityPage + 1} of {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={(ipActivityPage + 1) * pageSize >= ipActivityTotal}
                onClick={() => onIpActivityPageChange(ipActivityPage + 1)}
              >
                Next
              </Button>
            </div>
          ) : null}
        </div>
      </SecurityWorkspaceFrame>

      <Sheet
        open={Boolean(selectedIpDetail)}
        onOpenChange={(open) => {
          if (!open) onSelectedIpDetailChange(null);
        }}
      >
        <SheetContent className="w-full sm:max-w-2xl data-[side=right]:sm:max-w-2xl">
          <SheetHeader>
            <SheetTitle>Activity for {selectedIpDetail}</SheetTitle>
            <SheetDescription>
              {ipEventsTotal} event{ipEventsTotal !== 1 ? "s" : ""} in the last {ipActivityHours} hour
              {ipActivityHours !== 1 ? "s" : ""}
            </SheetDescription>
          </SheetHeader>
          <ScrollArea className="mt-4 h-[calc(100vh-8rem)] pr-4">
            {ipEventsLoading ? (
              <p className="text-sm text-muted-foreground">Loading events…</p>
            ) : ipEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground">No events found for this IP.</p>
            ) : (
              <div className="space-y-2">
                {ipEvents.map((event) => (
                  <div key={event.id} className="flex items-start gap-3 border bg-muted/20 p-3">
                    <div className="mt-0.5">
                      <Badge
                        variant={
                          event.status === "warning" || event.status === "error"
                            ? "destructive"
                            : "secondary"
                        }
                        className="text-[10px]"
                      >
                        {event.eventType}
                      </Badge>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-foreground">{event.message || event.eventType}</p>
                      <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
                        {event.userEmail ? (
                          <span>
                            {event.userName ? `${event.userName} (${event.userEmail})` : event.userEmail}
                          </span>
                        ) : null}
                        {event.createdAt ? <span>{formatDateTime(event.createdAt)}</span> : null}
                      </div>
                      {event.userAgent ? (
                        <p className="mt-1 truncate text-[11px] text-muted-foreground/60">{event.userAgent}</p>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </SheetContent>
      </Sheet>
    </>
  );
}
