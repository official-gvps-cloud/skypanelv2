export const ADMIN_DASHBOARD_WIDGET_IDS = [
  "orders_chart",
  "best_sellers",
  "latest_orders",
  "pending_tickets",
  "upcoming_invoices",
  "clients_online",
  "staff_online",
  "tasks",
  "reminders",
  "notes",
] as const;

export type AdminDashboardWidgetId =
  (typeof ADMIN_DASHBOARD_WIDGET_IDS)[number];

export interface AdminWidgetLayoutItem {
  id: AdminDashboardWidgetId;
  visible: boolean;
  order: number;
}

export interface AdminDashboardSummary {
  income: { month: number; allTime: number };
  cash: number;
  clients: number;
  tickets: { open: number; inProgress: number; urgent: number };
  overdueInvoices: number;
  upcomingPayments: number;
  ordersInProgress: number;
  reminders: { count: number };
  monthlyRevenue: Array<{ month: string; amount: number }>;
  ordersChart: Array<{ day: string; orders: number }>;
  bestSellers: Array<{ product: string; name: string; sold: number }>;
  latestOrders: Array<{
    id: string;
    kind: string;
    label: string;
    status: string;
    createdAt: string;
  }>;
  pendingTickets: Array<{
    id: string;
    subject: string;
    status: string;
    priority: string;
    createdAt: string;
    userEmail: string | null;
  }>;
  upcomingInvoices: Array<{
    id: string;
    kind: string;
    label: string;
    dueAt: string;
    orgName: string | null;
    amount: number | null;
  }>;
  clientsOnline: Array<{
    id: string;
    name: string | null;
    email: string;
    lastActiveAt: string;
  }>;
  staffOnline: Array<{
    id: string;
    name: string | null;
    email: string;
    lastActiveAt: string;
  }>;
}

export interface AdminNotePreview {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
}

export type AdminDashboardItemType = "reminder" | "task" | "note";
export type AdminDashboardLinkKind = "ticket" | "client";

export interface AdminDashboardItem {
  id: string;
  type: AdminDashboardItemType;
  title: string;
  body: string | null;
  dueAt: string | null;
  linkKind: AdminDashboardLinkKind | null;
  linkId: string | null;
  linkLabel: string | null;
  linkHref: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminDashboardLinkTicket {
  id: string;
  subject: string;
}

export interface AdminDashboardLinkClient {
  id: string;
  name: string | null;
  email: string;
}

export interface AdminDashboardItemsPayload {
  items: AdminDashboardItem[];
  tickets: AdminDashboardLinkTicket[];
  clients: AdminDashboardLinkClient[];
}

export const adminDashboardKeys = {
  all: ["admin-dashboard"] as const,
  layout: () => [...adminDashboardKeys.all, "widgets"] as const,
  summary: () => [...adminDashboardKeys.all, "summary"] as const,
  items: () => [...adminDashboardKeys.all, "items"] as const,
};
