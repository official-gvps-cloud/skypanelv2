import {
  Building2,
  BookOpen,
  ClipboardList,
  BarChart3,
  CalendarClock,
  Cloud,
  CreditCard,
  Database,
  FileText,
  Globe,
  HelpCircle,
  Key,
  LayoutDashboard,
  LifeBuoy,
  ListChecks,
  Megaphone,
  Mail,
  MessageSquare,
  Network,
  Palette,
  Receipt,
  ScrollText,
  Server,
  Settings,
  Shield,
  ShieldCheck,
  Slack,
  Hash,
  Tags,
  TicketPercent,
  ToggleLeft,
  Users,
  Workflow,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export interface AdminNavSection {
  id: string;
  title: string;
  /** Canonical path under `/admin` (no trailing slash). */
  path: string;
  /** Icon shown beside the section in the sidebar drill-down / flyout. */
  icon?: LucideIcon;
  /** Workspace / breadcrumb leaf title (defaults to `title`). */
  workspaceTitle?: string;
}

export interface AdminNavGroup {
  id: string;
  order: number;
  title: string;
  icon: LucideIcon;
  defaultPath: string;
  sections: AdminNavSection[];
  requiresHosting?: boolean;
}

export interface AdminNavItem {
  title: string;
  url: string;
  icon: LucideIcon;
  isActive?: boolean;
  items?: {
    title: string;
    url: string;
    isActive?: boolean;
    icon?: LucideIcon;
  }[];
}

const pathMatches = (pathname: string, target: string): boolean => {
  const path = pathname.replace(/\/+$/, "") || "/";
  const base = target.replace(/\/+$/, "") || "/";
  return path === base || path.startsWith(`${base}/`);
};

/**
 * Canonical admin IA — drives sidebar, command palette, breadcrumbs, and
 * workspace titles. Section `path`s are real React Router paths.
 *
 * Order principle: daily ops → customers → infrastructure → catalog → money
 * → site content → system settings.
 */
export const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
  {
    id: "support",
    order: 2,
    title: "Support",
    icon: LifeBuoy,
    defaultPath: "/admin/support",
    sections: [
      { id: "support", title: "Tickets", path: "/admin/support", icon: LifeBuoy },
      {
        id: "departments",
        title: "Departments",
        path: "/admin/support/departments",
        icon: Building2,
      },
      {
        id: "contact",
        title: "Contact Management",
        path: "/admin/support/contact",
        icon: Mail,
      },
      {
        id: "service-requests",
        title: "Service Requests",
        path: "/admin/support/service-requests",
        icon: ClipboardList,
      },
    ],
  },
  {
    id: "customers",
    order: 3,
    title: "Customers",
    icon: Users,
    defaultPath: "/admin/customers/users",
    sections: [
      { id: "users", title: "Users", path: "/admin/customers/users", icon: Users },
      {
        id: "organizations",
        title: "Organizations",
        path: "/admin/customers/organizations",
        icon: Globe,
      },
      { id: "ssh-keys", title: "SSH Keys", path: "/admin/customers/ssh-keys", icon: Key },
    ],
  },
  {
    id: "compute",
    order: 4,
    title: "Compute",
    icon: Cloud,
    defaultPath: "/admin/compute/servers",
    sections: [
      { id: "servers", title: "Servers", path: "/admin/compute/servers", icon: Server },
      {
        id: "networking",
        title: "Networking",
        path: "/admin/compute/networking",
        icon: Network,
      },
      {
        id: "stackscripts",
        title: "StackScripts",
        path: "/admin/compute/stackscripts",
        icon: ScrollText,
      },
      { id: "regions", title: "Regions", path: "/admin/compute/regions", icon: Globe },
      { id: "providers", title: "Providers", path: "/admin/compute/providers", icon: Cloud },
      {
        id: "linode-account",
        title: "Linode Account",
        path: "/admin/compute/linode-account",
        icon: CreditCard,
      },
      {
        id: "app-platform",
        title: "App Platform",
        path: "/admin/compute/app-platform",
        icon: Server,
      },
    ],
  },
  {
    id: "catalog",
    order: 5,
    title: "Catalog",
    icon: Tags,
    defaultPath: "/admin/catalog/vps-plans",
    sections: [
      { id: "vps-plans", title: "VPS Plans", path: "/admin/catalog/vps-plans", icon: Server },
      {
        id: "volume-pricing",
        title: "Volume Pricing",
        path: "/admin/catalog/volume-pricing",
        icon: Database,
      },
      {
        id: "reserved-ip-pricing",
        title: "Reserved IP Pricing",
        path: "/admin/catalog/reserved-ip-pricing",
        icon: Network,
      },
      {
        id: "category-mappings",
        title: "Category Mappings",
        path: "/admin/catalog/category-mappings",
        icon: Tags,
      },
      {
        id: "product-availability",
        title: "Product Availability",
        path: "/admin/catalog/product-availability",
        icon: ToggleLeft,
      },
    ],
  },
  {
    id: "web-hosting",
    order: 6,
    title: "Web Hosting",
    icon: Globe,
    defaultPath: "/admin/hosting",
    requiresHosting: true,
    sections: [
      { id: "hosting", title: "Integration", path: "/admin/hosting", icon: Settings },
      { id: "hosting-fleet", title: "Fleet", path: "/admin/hosting/fleet", icon: Server },
      { id: "hosting-plans", title: "Plans", path: "/admin/hosting/plans", icon: Tags },
      {
        id: "hosting-subscriptions",
        title: "Subscriptions",
        path: "/admin/hosting/subscriptions",
        icon: Globe,
      },
    ],
  },
  {
    id: "billing",
    order: 7,
    title: "Billing",
    icon: CreditCard,
    defaultPath: "/admin/billing",
    sections: [
      { id: "billing", title: "Overview", path: "/admin/billing", icon: CreditCard },
      {
        id: "egress-credits",
        title: "Egress Credits",
        path: "/admin/billing/egress-credits",
        icon: Receipt,
      },
      { id: "refunds", title: "Refunds", path: "/admin/billing/refunds", icon: Receipt },
      { id: "coupons", title: "Coupons", path: "/admin/billing/coupons", icon: TicketPercent },
      {
        id: "tax-rules",
        title: "Tax Rules",
        path: "/admin/billing/tax-rules",
        icon: Receipt,
      },
      {
        id: "reports",
        title: "Reports",
        path: "/admin/billing/reports",
        icon: BarChart3,
      },
    ],
  },
  {
    id: "content",
    order: 8,
    title: "Content",
    icon: BookOpen,
    defaultPath: "/admin/content/blog",
    sections: [
      { id: "blog", title: "Blog Posts", path: "/admin/content/blog", icon: FileText },
      {
        id: "blog-categories",
        title: "Blog Categories",
        path: "/admin/content/blog/categories",
        icon: Tags,
      },
      { id: "blog-tags", title: "Blog Tags", path: "/admin/content/blog/tags", icon: Hash },
      {
        id: "documentation",
        title: "Documentation",
        path: "/admin/content/documentation",
        icon: BookOpen,
      },
      { id: "faq", title: "FAQ", path: "/admin/content/faq", icon: HelpCircle },
    ],
  },
  {
    id: "communications",
    order: 9,
    title: "Communications",
    icon: MessageSquare,
    defaultPath: "/admin/comms/announcements",
    sections: [
      {
        id: "announcements",
        title: "Announcements",
        path: "/admin/comms/announcements",
        icon: Megaphone,
      },
      {
        id: "email-templates",
        title: "Email Templates",
        path: "/admin/comms/email-templates",
        icon: Mail,
      },
      {
        id: "notification-queue",
        title: "Notification Queue",
        path: "/admin/comms/notification-queue",
        icon: Mail,
      },
      {
        id: "discord",
        title: "Discord Webhooks",
        path: "/admin/comms/discord",
        icon: Megaphone,
      },
      { id: "slack", title: "Slack Webhooks", path: "/admin/comms/slack", icon: Slack },
    ],
  },
  {
    id: "operations",
    order: 10,
    title: "Operations",
    icon: Workflow,
    defaultPath: "/admin/operations/provisioning",
    sections: [
      {
        id: "provisioning",
        title: "Provisioning Queue",
        path: "/admin/operations/provisioning",
        icon: ListChecks,
      },
      {
        id: "automation",
        title: "Automation",
        path: "/admin/operations/automation",
        icon: CalendarClock,
      },
    ],
  },
  {
    id: "system",
    order: 11,
    title: "System",
    icon: ShieldCheck,
    defaultPath: "/admin/system/security",
    sections: [
      {
        id: "security",
        title: "Security",
        path: "/admin/system/security",
        icon: Shield,
      },
      {
        id: "staff-sessions",
        title: "Staff Sessions",
        path: "/admin/system/staff-sessions",
        icon: Users,
      },
      {
        id: "maintenance",
        title: "Maintenance",
        path: "/admin/system/maintenance",
        icon: Wrench,
      },
      { id: "theme", title: "Theme", path: "/admin/system/theme", icon: Palette },
      {
        id: "activity",
        title: "Activity Log",
        path: "/admin/system/activity",
        icon: ScrollText,
      },
    ],
  },
];

const visibleNavGroups = (hostingEnabled: boolean) =>
  ADMIN_NAV_GROUPS.filter((group) => !group.requiresHosting || hostingEnabled).sort(
    (a, b) => a.order - b.order,
  );

export function buildAdminNavItems(
  pathname: string,
  options: { hostingEnabled?: boolean } = {},
): AdminNavItem[] {
  const { hostingEnabled = true } = options;
  const path = pathname.replace(/\/+$/, "") || "/";
  const isDashboard = path === "/admin";

  const dashboard: AdminNavItem = {
    title: "Dashboard",
    icon: LayoutDashboard,
    url: "/admin",
    isActive: isDashboard,
  };

  const groups = visibleNavGroups(hostingEnabled).map((group) => {
    const activeSection = [...group.sections]
      .sort((a, b) => b.path.length - a.path.length)
      .find((section) => pathMatches(path, section.path));

    return {
      title: group.title,
      icon: group.icon,
      url: group.defaultPath,
      isActive: Boolean(activeSection),
      items: group.sections.map((section) => ({
        title: section.title,
        url: section.path,
        isActive: activeSection?.id === section.id,
        icon: section.icon,
      })),
    };
  });

  return [dashboard, ...groups];
}

/** Flat list of all section leaves (for command palette, etc.). */
export function getAdminNavSections(hostingEnabled = true): AdminNavSection[] {
  return visibleNavGroups(hostingEnabled).flatMap((group) => group.sections);
}

/** Resolve workspace title for an admin pathname, or null if not under a known section. */
export function getAdminSectionTitle(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/admin") return "Admin";
  if (path.startsWith("/admin/billing/transactions/")) return "Transaction Details";
  if (path.startsWith("/admin/billing/invoices/")) return "Invoice Details";

  const sections = getAdminNavSections(true);
  const sorted = [...sections].sort((a, b) => b.path.length - a.path.length);
  for (const section of sorted) {
    if (pathMatches(path, section.path)) {
      return section.workspaceTitle ?? section.title;
    }
  }
  return null;
}

/** Breadcrumb trail for an admin pathname (excluding the leading Admin crumb). */
export function getAdminBreadcrumbTrail(
  pathname: string,
): Array<{ label: string; href?: string }> {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/admin") return [];

  for (const group of ADMIN_NAV_GROUPS) {
    const section = [...group.sections]
      .sort((a, b) => b.path.length - a.path.length)
      .find((s) => pathMatches(path, s.path));
    if (!section) continue;

    const trail: Array<{ label: string; href?: string }> = [
      { label: group.title, href: group.defaultPath },
    ];

    // User detail: Admin → Customers → Users → User
    if (section.id === "users" && path !== section.path) {
      trail.push({ label: section.title, href: section.path });
      trail.push({ label: "User" });
      return trail;
    }

    // Transaction detail: Admin → Billing → Overview → Transaction
    if (section.id === "billing" && path.startsWith("/admin/billing/transactions/")) {
      trail.push({ label: section.title, href: section.path });
      trail.push({ label: "Transaction" });
      return trail;
    }

    // Invoice detail: Admin → Billing → Invoices (tab) → Invoice
    if (section.id === "billing" && path.startsWith("/admin/billing/invoices/")) {
      trail.push({ label: "Invoices", href: "/admin/billing?tab=invoices" });
      trail.push({ label: "Invoice" });
      return trail;
    }

    trail.push({ label: section.title });
    return trail;
  }

  return [];
}
