import { useMemo, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  CreditCard,
  LifeBuoy,
  RefreshCw,
  Server,
  Users,
} from "lucide-react";

import { apiClient } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Frame,
  FrameDescription,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/shared/frame";
import { MetricCell } from "@/components/shared/metric-cell";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const adminReportKeys = {
  all: ["admin-reports"] as const,
  range: (from: string, to: string) => [...adminReportKeys.all, from, to] as const,
};

interface PeriodCompare {
  current: number;
  previous: number;
  delta: number;
  deltaPercent: number | null;
}

interface AdminReportPayload {
  range: {
    from: string;
    toExclusive: string;
    previousFrom: string;
    previousToExclusive: string;
    fromDate: string;
    toDate: string;
    previousFromDate: string;
    previousToDate: string;
    days: number;
  };
  clients: {
    newUsers: PeriodCompare;
    newOrganizations: PeriodCompare;
    usersAsOfEnd: PeriodCompare;
    organizationsAsOfEnd: PeriodCompare;
  };
  services: {
    vpsCreated: PeriodCompare;
    vpsActiveAsOfEnd: PeriodCompare;
    hostingCreated: PeriodCompare;
    hostingActiveAsOfEnd: PeriodCompare;
    platformCreated: PeriodCompare;
    platformActiveAsOfEnd: PeriodCompare;
    activeTotalAsOfEnd: PeriodCompare;
  };
  invoices: {
    count: PeriodCompare;
    totalAmount: PeriodCompare;
    revenue: PeriodCompare;
    transactionCount: PeriodCompare;
  };
  support: {
    opened: PeriodCompare;
    closed: PeriodCompare;
    resolved: PeriodCompare;
  };
}

interface ReportRow {
  key: string;
  label: string;
  metric: PeriodCompare;
  kind: "count" | "money";
}

const EMPTY_ROWS: ReportRow[] = [];

function utcTodayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function addUtcDaysYmd(ymd: string, days: number): string {
  const [year, month, day] = ymd.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function lastDayOfPrevMonth(ymd: string): { from: string; to: string } {
  const [year, month] = ymd.split("-").map(Number);
  const firstThisMonth = new Date(Date.UTC(year, month - 1, 1));
  const lastPrev = addUtcDaysYmd(firstThisMonth.toISOString().slice(0, 10), -1);
  const [py, pm] = lastPrev.split("-");
  return { from: `${py}-${pm}-01`, to: lastPrev };
}

function parseBound(raw: string | null, fallback: string): string {
  if (raw && DATE_ONLY.test(raw)) return raw;
  return fallback;
}

function formatCount(n: number): string {
  return n.toLocaleString();
}

function formatPct(metric: PeriodCompare): string {
  if (metric.deltaPercent == null) return "n/a";
  const sign = metric.deltaPercent > 0 ? "+" : "";
  return `${sign}${metric.deltaPercent.toFixed(1)}%`;
}

interface Preset {
  id: string;
  label: string;
  range: (today: string) => { from: string; to: string };
}

const PRESETS: Preset[] = [
  { id: "7d", label: "7 days", range: (today) => ({ from: addUtcDaysYmd(today, -6), to: today }) },
  { id: "30d", label: "30 days", range: (today) => ({ from: addUtcDaysYmd(today, -29), to: today }) },
  { id: "90d", label: "90 days", range: (today) => ({ from: addUtcDaysYmd(today, -89), to: today }) },
  {
    id: "this-month",
    label: "This month",
    range: (today) => ({ from: `${today.slice(0, 7)}-01`, to: today }),
  },
  { id: "last-month", label: "Last month", range: (today) => lastDayOfPrevMonth(today) },
];

export function AdminReportsPanel() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { formatLedgerAdaptive } = useMoneyFormat();

  const today = utcTodayYmd();
  const defaultFrom = addUtcDaysYmd(today, -29);
  const from = parseBound(searchParams.get("from"), defaultFrom);
  const to = parseBound(searchParams.get("to"), today);
  const rangeValid = from <= to;

  const query = useQuery({
    queryKey: adminReportKeys.range(from, to),
    enabled: rangeValid,
    staleTime: 60_000,
    queryFn: async () => {
      const data = await apiClient.get<{ success?: boolean; report: AdminReportPayload }>(
        `/admin/reports?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      );
      if (!data?.report) {
        throw new Error("Report payload missing");
      }
      return data.report;
    },
  });

  const report = query.data;

  const clientRows = useMemo((): ReportRow[] => {
    if (!report) return EMPTY_ROWS;
    return [
      { key: "new-users", label: "New customers", metric: report.clients.newUsers, kind: "count" },
      {
        key: "new-orgs",
        label: "New organizations",
        metric: report.clients.newOrganizations,
        kind: "count",
      },
      {
        key: "users-as-of",
        label: "Customers as of period end",
        metric: report.clients.usersAsOfEnd,
        kind: "count",
      },
      {
        key: "orgs-as-of",
        label: "Organizations as of period end",
        metric: report.clients.organizationsAsOfEnd,
        kind: "count",
      },
    ];
  }, [report]);

  const serviceRows = useMemo((): ReportRow[] => {
    if (!report) return EMPTY_ROWS;
    return [
      {
        key: "active-total",
        label: "Active services (VPS + hosting + App Platform)",
        metric: report.services.activeTotalAsOfEnd,
        kind: "count",
      },
      { key: "vps-active", label: "Active VPS as of end", metric: report.services.vpsActiveAsOfEnd, kind: "count" },
      { key: "vps-created", label: "VPS created", metric: report.services.vpsCreated, kind: "count" },
      {
        key: "hosting-active",
        label: "Active hosting as of end",
        metric: report.services.hostingActiveAsOfEnd,
        kind: "count",
      },
      {
        key: "hosting-created",
        label: "Hosting subscriptions created",
        metric: report.services.hostingCreated,
        kind: "count",
      },
      {
        key: "platform-active",
        label: "App Platform servers as of end",
        metric: report.services.platformActiveAsOfEnd,
        kind: "count",
      },
      {
        key: "platform-created",
        label: "App Platform servers created",
        metric: report.services.platformCreated,
        kind: "count",
      },
    ];
  }, [report]);

  const invoiceRows = useMemo((): ReportRow[] => {
    if (!report) return EMPTY_ROWS;
    return [
      { key: "revenue", label: "Cash revenue", metric: report.invoices.revenue, kind: "money" },
      { key: "invoice-count", label: "Invoices issued", metric: report.invoices.count, kind: "count" },
      { key: "invoice-total", label: "Invoice total", metric: report.invoices.totalAmount, kind: "money" },
      {
        key: "txn-count",
        label: "Completed cash transactions",
        metric: report.invoices.transactionCount,
        kind: "count",
      },
    ];
  }, [report]);

  const supportRows = useMemo((): ReportRow[] => {
    if (!report) return EMPTY_ROWS;
    return [
      { key: "opened", label: "Tickets opened", metric: report.support.opened, kind: "count" },
      { key: "closed", label: "Tickets closed", metric: report.support.closed, kind: "count" },
      { key: "resolved", label: "Tickets resolved", metric: report.support.resolved, kind: "count" },
    ];
  }, [report]);

  const applyRange = (nextFrom: string, nextTo: string) => {
    setSearchParams({ from: nextFrom, to: nextTo }, { replace: true });
  };

  const formatValue = (row: ReportRow) =>
    row.kind === "money" ? formatLedgerAdaptive(row.metric.current) : formatCount(row.metric.current);

  const formatPrevious = (row: ReportRow) =>
    row.kind === "money" ? formatLedgerAdaptive(row.metric.previous) : formatCount(row.metric.previous);

  const formatDelta = (row: ReportRow) => {
    const sign = row.metric.delta > 0 ? "+" : "";
    const amount =
      row.kind === "money"
        ? formatLedgerAdaptive(row.metric.delta)
        : `${sign}${formatCount(row.metric.delta)}`;
    return `${amount} (${formatPct(row.metric)})`;
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Frame>
        <FrameHeader>
          <FrameTitle>Range</FrameTitle>
          <FrameDescription>
            UTC inclusive dates. Previous period is the matching {report?.range.days ?? 30} day
            window before this range.
          </FrameDescription>
        </FrameHeader>
        <FramePanel className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Range presets">
            {PRESETS.map((preset) => {
              const next = preset.range(today);
              const active = from === next.from && to === next.to;
              return (
                <Button
                  key={preset.id}
                  type="button"
                  size="sm"
                  variant={active ? "default" : "outline"}
                  aria-pressed={active}
                  onClick={() => applyRange(next.from, next.to)}
                >
                  {preset.label}
                </Button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="admin-report-from">From</Label>
              <Input
                id="admin-report-from"
                type="date"
                value={from}
                max={to}
                onChange={(event) => applyRange(event.target.value, to)}
                className="w-[11rem]"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="admin-report-to">To</Label>
              <Input
                id="admin-report-to"
                type="date"
                value={to}
                min={from}
                max={today}
                onChange={(event) => applyRange(from, event.target.value)}
                className="w-[11rem]"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={() => query.refetch()}
              disabled={query.isFetching || !rangeValid}
            >
              <RefreshCw className={cn("h-4 w-4", query.isFetching && "animate-spin")} />
              Refresh
            </Button>
          </div>
          {!rangeValid ? (
            <p className="text-sm text-destructive">From must be on or before To.</p>
          ) : null}
          {query.isError ? (
            <p className="text-sm text-destructive">
              {(query.error as Error)?.message || "Failed to load report"}
            </p>
          ) : null}
        </FramePanel>
      </Frame>

      <Frame className="w-full border-l-2 border-l-primary/40" dense>
        <FramePanel className="p-0 shadow-none">
          <div className="grid divide-y divide-border sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4">
            <HeadlineCell
              title="New customers"
              icon={<Users />}
              loading={query.isLoading}
              metric={report?.clients.newUsers}
              format={formatCount}
            />
            <HeadlineCell
              title="Active services"
              icon={<Server />}
              loading={query.isLoading}
              metric={report?.services.activeTotalAsOfEnd}
              format={formatCount}
            />
            <HeadlineCell
              title="Cash revenue"
              icon={<CreditCard />}
              loading={query.isLoading}
              metric={report?.invoices.revenue}
              format={formatLedgerAdaptive}
            />
            <HeadlineCell
              title="Tickets opened"
              icon={<LifeBuoy />}
              loading={query.isLoading}
              metric={report?.support.opened}
              format={formatCount}
            />
          </div>
        </FramePanel>
      </Frame>

      <div className="grid gap-6 lg:grid-cols-2">
        <CompareTable
          title="Clients"
          description="New customer users and organizations vs the previous period."
          icon={<Users className="h-4 w-4" />}
          rows={clientRows}
          loading={query.isLoading}
          formatValue={formatValue}
          formatPrevious={formatPrevious}
          formatDelta={formatDelta}
        />
        <CompareTable
          title="Services"
          description="Active as-of period end uses created/deleted timestamps (VPS deleted_at, hosting cancelled_at)."
          icon={<Server className="h-4 w-4" />}
          rows={serviceRows}
          loading={query.isLoading}
          formatValue={formatValue}
          formatPrevious={formatPrevious}
          formatDelta={formatDelta}
        />
        <CompareTable
          title="Invoices & revenue"
          description="Revenue matches billing stats: completed external cash receipts, excluding admin/internal ledger moves."
          icon={<CreditCard className="h-4 w-4" />}
          rows={invoiceRows}
          loading={query.isLoading}
          formatValue={formatValue}
          formatPrevious={formatPrevious}
          formatDelta={formatDelta}
        />
        <CompareTable
          title="Support"
          description="Opened uses created_at; closed/resolved use closed_at and resolved_at."
          icon={<LifeBuoy className="h-4 w-4" />}
          rows={supportRows}
          loading={query.isLoading}
          formatValue={formatValue}
          formatPrevious={formatPrevious}
          formatDelta={formatDelta}
        />
      </div>
    </div>
  );
}

function HeadlineCell({
  title,
  icon,
  loading,
  metric,
  format,
}: {
  title: string;
  icon: ReactNode;
  loading: boolean;
  metric: PeriodCompare | undefined;
  format: (n: number) => string;
}) {
  return (
    <MetricCell
      title={title}
      icon={icon}
      value={loading || !metric ? <Skeleton className="h-8 w-24" /> : format(metric.current)}
      context={
        loading || !metric
          ? "Loading previous period…"
          : `Prev ${format(metric.previous)} · ${formatPct(metric)}`
      }
    />
  );
}

function CompareTable({
  title,
  description,
  icon,
  rows,
  loading,
  formatValue,
  formatPrevious,
  formatDelta,
}: {
  title: string;
  description: string;
  icon: ReactNode;
  rows: ReportRow[];
  loading: boolean;
  formatValue: (row: ReportRow) => string;
  formatPrevious: (row: ReportRow) => string;
  formatDelta: (row: ReportRow) => string;
}) {
  return (
    <Frame>
      <FrameHeader>
        <FrameTitle className="flex items-center gap-2">
          {icon}
          {title}
        </FrameTitle>
        <FrameDescription>{description}</FrameDescription>
      </FrameHeader>
      <FramePanel className="p-0">
        {loading && rows.length === 0 ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Metric</TableHead>
                <TableHead className="text-right">Current</TableHead>
                <TableHead className="text-right">Previous</TableHead>
                <TableHead className="text-right">Change</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.key}>
                  <TableCell className="font-medium">{row.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatValue(row)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {formatPrevious(row)}
                  </TableCell>
                  <TableCell className="text-right">
                    <DeltaBadge metric={row.metric} label={formatDelta(row)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </FramePanel>
    </Frame>
  );
}

function DeltaBadge({ metric, label }: { metric: PeriodCompare; label: string }) {
  const variant =
    metric.delta > 0 ? "success-light" : metric.delta < 0 ? "destructive-light" : "outline";
  return (
    <Badge variant={variant} className="tabular-nums">
      {label}
    </Badge>
  );
}
