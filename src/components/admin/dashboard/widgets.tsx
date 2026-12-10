import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/formatters";
import { WidgetCard } from "./WidgetCard";
import { WidgetEmpty } from "./WidgetEmpty";
import { WIDGET_CATALOG_BY_ID } from "./catalog";
import type {
  AdminDashboardSummary,
  AdminDashboardWidgetId,
} from "./types";

function money(value: number | null | undefined): string {
  if (value == null || Number.isNaN(Number(value))) return "—";
  try {
    return formatCurrency(Number(value), { billedUsd: true }) ?? `$${Number(value).toFixed(2)}`;
  } catch {
    return `$${Number(value).toFixed(2)}`;
  }
}

function relativeTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString();
}

const EMPTY_SELLERS: AdminDashboardSummary["bestSellers"] = [];
const EMPTY_ORDERS: AdminDashboardSummary["latestOrders"] = [];
const EMPTY_TICKETS: AdminDashboardSummary["pendingTickets"] = [];
const EMPTY_INVOICES: AdminDashboardSummary["upcomingInvoices"] = [];
const EMPTY_PEOPLE: AdminDashboardSummary["clientsOnline"] = [];
const EMPTY_CHART: AdminDashboardSummary["ordersChart"] = [];

function productLabel(product: string): string {
  if (product === "vps") return "VPS";
  if (product === "hosting") return "Hosting";
  if (product === "platform") return "App Platform";
  return product;
}

function WidgetList({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <ul className="divide-y divide-border overflow-hidden border border-border">
      {children}
    </ul>
  );
}

const ordersChartConfig = {
  orders: { label: "Orders" },
} satisfies ChartConfig;

export function OrdersChartWidget({
  summary,
  isLoading,
  onOpen,
}: {
  summary?: AdminDashboardSummary;
  isLoading?: boolean;
  onOpen?: () => void;
}) {
  const data = summary?.ordersChart ?? EMPTY_CHART;
  const hasSeries = Boolean(data?.some((row) => row.orders > 0));
  return (
    <WidgetCard id="orders_chart" isLoading={isLoading} onOpen={onOpen}>
      {!hasSeries ? (
        <WidgetEmpty
          icon={WIDGET_CATALOG_BY_ID.orders_chart.icon}
          title="No orders in this window"
          description="New VPS, hosting, and App Platform services will plot here as they are created."
        />
      ) : (
        <ChartContainer config={ordersChartConfig} className="h-48 w-full">
          <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
            <XAxis
              dataKey="day"
              tick={{ fontSize: 11 }}
              tickFormatter={(value: string) => value.slice(5)}
            />
            <YAxis allowDecimals={false} width={28} tick={{ fontSize: 11 }} />
            <ChartTooltip
              cursor={{
                stroke: "var(--muted-foreground)",
                strokeWidth: 1,
                strokeDasharray: "3 3",
              }}
              content={
                <ChartTooltipContent labelFormatter={(value) => String(value)} />
              }
            />
            <Area
              type="monotone"
              dataKey="orders"
              stroke="var(--primary)"
              fill="var(--primary)"
              fillOpacity={0.15}
            />
          </AreaChart>
        </ChartContainer>
      )}
    </WidgetCard>
  );
}

export function BestSellersWidget({
  summary,
  isLoading,
  onOpen,
}: {
  summary?: AdminDashboardSummary;
  isLoading?: boolean;
  onOpen?: () => void;
}) {
  const rows = summary?.bestSellers ?? EMPTY_SELLERS;
  return (
    <WidgetCard id="best_sellers" isLoading={isLoading} onOpen={onOpen}>
      {rows.length === 0 ? (
        <WidgetEmpty
          icon={WIDGET_CATALOG_BY_ID.best_sellers.icon}
          title="No live services yet"
          description="Plan popularity is counted from live VPS, hosting, and App Platform services."
        />
      ) : (
        <WidgetList>
          {rows.map((row) => (
            <li
              key={`${row.product}-${row.name}`}
              className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">{row.name}</span>
                <span className="text-xs text-muted-foreground">
                  {productLabel(row.product)}
                </span>
              </span>
              <span className="tabular-nums text-muted-foreground">
                {row.sold.toLocaleString()}
              </span>
            </li>
          ))}
        </WidgetList>
      )}
    </WidgetCard>
  );
}

export function LatestOrdersWidget({
  summary,
  isLoading,
  onOpen,
}: {
  summary?: AdminDashboardSummary;
  isLoading?: boolean;
  onOpen?: () => void;
}) {
  const navigate = useNavigate();
  const rows = summary?.latestOrders ?? EMPTY_ORDERS;
  return (
    <WidgetCard id="latest_orders" isLoading={isLoading} onOpen={onOpen}>
      {rows.length === 0 ? (
        <WidgetEmpty
          icon={WIDGET_CATALOG_BY_ID.latest_orders.icon}
          title="No recent orders"
          description="Newly created VPS, hosting, and App Platform services show up here."
        />
      ) : (
        <WidgetList>
          {rows.map((row) => (
            <li key={`${row.kind}-${row.id}`}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-accent"
                onClick={() => {
                  if (row.kind === "hosting") navigate("/admin/hosting");
                  else if (row.kind === "platform") navigate("/admin/compute/app-platform");
                  else navigate("/admin/compute/servers");
                }}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{row.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {productLabel(row.kind)} · {relativeTime(row.createdAt)}
                  </span>
                </span>
                <Badge variant="outline" className="capitalize">
                  {row.status}
                </Badge>
              </button>
            </li>
          ))}
        </WidgetList>
      )}
    </WidgetCard>
  );
}

export function PendingTicketsWidget({
  summary,
  isLoading,
  onOpen,
}: {
  summary?: AdminDashboardSummary;
  isLoading?: boolean;
  onOpen?: () => void;
}) {
  const navigate = useNavigate();
  const rows = summary?.pendingTickets ?? EMPTY_TICKETS;
  return (
    <WidgetCard id="pending_tickets" isLoading={isLoading} onOpen={onOpen}>
      {rows.length === 0 ? (
        <WidgetEmpty
          icon={WIDGET_CATALOG_BY_ID.pending_tickets.icon}
          title="Queue is clear"
          description="Open and in-progress tickets will appear here."
        />
      ) : (
        <WidgetList>
          {rows.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                className="flex w-full items-start justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-accent"
                onClick={() => navigate("/admin/support")}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{row.subject}</span>
                  <span className="text-xs text-muted-foreground">
                    {row.userEmail || row.id}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <Badge variant="outline" className="capitalize">
                    {row.status}
                  </Badge>
                  {row.priority === "urgent" ? (
                    <Badge variant="destructive">urgent</Badge>
                  ) : null}
                </span>
              </button>
            </li>
          ))}
        </WidgetList>
      )}
    </WidgetCard>
  );
}

export function UpcomingInvoicesWidget({
  summary,
  isLoading,
  onOpen,
}: {
  summary?: AdminDashboardSummary;
  isLoading?: boolean;
  onOpen?: () => void;
}) {
  const rows = summary?.upcomingInvoices ?? EMPTY_INVOICES;
  return (
    <WidgetCard id="upcoming_invoices" isLoading={isLoading} onOpen={onOpen}>
      {rows.length === 0 ? (
        <WidgetEmpty
          icon={WIDGET_CATALOG_BY_ID.upcoming_invoices.icon}
          title="Nothing due in 14 days"
          description="Hosting and App Platform renewals show here when a period end is approaching."
        />
      ) : (
        <WidgetList>
          {rows.map((row) => (
            <li
              key={`${row.kind}-${row.id}`}
              className="flex items-start justify-between gap-3 px-3 py-2 text-sm"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">{row.label}</span>
                <span className="text-xs text-muted-foreground">
                  {row.orgName || productLabel(row.kind)} · {relativeTime(row.dueAt)}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">
                {row.amount == null ? "—" : money(row.amount)}
              </span>
            </li>
          ))}
        </WidgetList>
      )}
    </WidgetCard>
  );
}

function PresenceList({
  people,
  emptyTitle,
  emptyDescription,
  iconId,
}: {
  people: AdminDashboardSummary["clientsOnline"];
  emptyTitle: string;
  emptyDescription: string;
  iconId: AdminDashboardWidgetId;
}) {
  if (people.length === 0) {
    return (
      <WidgetEmpty
        icon={WIDGET_CATALOG_BY_ID[iconId].icon}
        title={emptyTitle}
        description={emptyDescription}
      />
    );
  }
  return (
    <WidgetList>
      {people.map((person) => (
        <li
          key={person.id}
          className="flex items-start justify-between gap-3 px-3 py-2 text-sm"
        >
          <span className="min-w-0">
            <span className="block truncate font-medium">
              {person.name || person.email}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {person.email}
            </span>
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {relativeTime(person.lastActiveAt)}
          </span>
        </li>
      ))}
    </WidgetList>
  );
}

export function ClientsOnlineWidget({
  summary,
  isLoading,
  onOpen,
}: {
  summary?: AdminDashboardSummary;
  isLoading?: boolean;
  onOpen?: () => void;
}) {
  return (
    <WidgetCard id="clients_online" isLoading={isLoading} onOpen={onOpen}>
      <PresenceList
        people={summary?.clientsOnline ?? EMPTY_PEOPLE}
        iconId="clients_online"
        emptyTitle="No clients online"
        emptyDescription="Customers with an active session in the last 15 minutes appear here."
      />
    </WidgetCard>
  );
}

export function StaffOnlineWidget({
  summary,
  isLoading,
  onOpen,
}: {
  summary?: AdminDashboardSummary;
  isLoading?: boolean;
  onOpen?: () => void;
}) {
  return (
    <WidgetCard id="staff_online" isLoading={isLoading} onOpen={onOpen}>
      <PresenceList
        people={summary?.staffOnline ?? EMPTY_PEOPLE}
        iconId="staff_online"
        emptyTitle="No staff signed in"
        emptyDescription="Admins with a non-revoked session appear here. This list stays empty when nobody is signed in."
      />
    </WidgetCard>
  );
}

export { NotesWidget, RemindersWidget, TasksWidget } from "./StaffItemWidgets";
