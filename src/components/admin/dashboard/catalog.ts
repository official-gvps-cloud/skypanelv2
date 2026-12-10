import {
  Bell,
  ClipboardList,
  CreditCard,
  Handshake,
  LayoutDashboard,
  LifeBuoy,
  ShoppingCart,
  StickyNote,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  ADMIN_DASHBOARD_WIDGET_IDS,
  type AdminDashboardWidgetId,
  type AdminWidgetLayoutItem,
} from "./types";

export interface StatStripItem {
  id: string;
  label: string;
  href?: string;
  icon: LucideIcon;
}

export const STAT_STRIP: StatStripItem[] = [
  {
    id: "income",
    label: "Income",
    href: "/admin/billing",
    icon: TrendingUp,
  },
  {
    id: "cash",
    label: "Cash",
    href: "/admin/billing",
    icon: Wallet,
  },
  {
    id: "clients",
    label: "Clients",
    href: "/admin/customers/users",
    icon: Users,
  },
  {
    id: "tickets",
    label: "Tickets",
    href: "/admin/support",
    icon: LifeBuoy,
  },
  {
    id: "overdue",
    label: "Overdue invoices",
    href: "/admin/billing",
    icon: CreditCard,
  },
  {
    id: "upcoming",
    label: "Upcoming payments",
    href: "/admin/billing",
    icon: Handshake,
  },
  {
    id: "orders",
    label: "Orders in progress",
    href: "/admin/compute/servers",
    icon: ShoppingCart,
  },
  {
    id: "reminders",
    label: "Reminders",
    icon: Bell,
  },
];

export interface WidgetCatalogItem {
  id: AdminDashboardWidgetId;
  title: string;
  description: string;
  href?: string;
  span?: 1 | 2;
  icon: LucideIcon;
}

export const WIDGET_CATALOG: WidgetCatalogItem[] = [
  {
    id: "orders_chart",
    title: "Orders",
    description: "New VPS, hosting, and App Platform orders over the last 14 days.",
    span: 2,
    icon: LayoutDashboard,
  },
  {
    id: "best_sellers",
    title: "Best sellers",
    description: "Plans with the most live services.",
    href: "/admin/catalog/vps-plans",
    icon: TrendingUp,
  },
  {
    id: "latest_orders",
    title: "Latest orders",
    description: "Most recently provisioned services.",
    href: "/admin/compute/servers",
    icon: ShoppingCart,
  },
  {
    id: "pending_tickets",
    title: "Pending tickets",
    description: "Open support queue.",
    href: "/admin/support",
    icon: LifeBuoy,
  },
  {
    id: "upcoming_invoices",
    title: "Upcoming invoices",
    description: "Hosting and App Platform renewals due in 14 days.",
    href: "/admin/billing",
    icon: CreditCard,
  },
  {
    id: "clients_online",
    title: "Clients online",
    description: "Customers with a session in the last 15 minutes.",
    href: "/admin/customers/users",
    icon: Users,
  },
  {
    id: "staff_online",
    title: "Staff online",
    description: "Admins with a signed-in session.",
    href: "/admin/system/staff-sessions",
    icon: Users,
  },
  {
    id: "tasks",
    title: "Tasks",
    description: "Your to-dos on this dashboard.",
    icon: ClipboardList,
  },
  {
    id: "reminders",
    title: "Reminders",
    description: "Follow-ups with due dates and optional ticket or client links.",
    icon: Bell,
  },
  {
    id: "notes",
    title: "Notes",
    description: "Scratch notes saved to your staff account.",
    icon: StickyNote,
  },
];

export const WIDGET_CATALOG_BY_ID = Object.fromEntries(
  WIDGET_CATALOG.map((item) => [item.id, item]),
) as Record<AdminDashboardWidgetId, WidgetCatalogItem>;

export const DEFAULT_WIDGET_LAYOUT: AdminWidgetLayoutItem[] =
  ADMIN_DASHBOARD_WIDGET_IDS.map((id, order) => ({
    id,
    visible: true,
    order,
  }));
