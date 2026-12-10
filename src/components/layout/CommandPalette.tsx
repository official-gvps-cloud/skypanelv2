/**
 * Site-wide command palette (⌘K / Ctrl+K).
 *
 * Two-column 7ovr search-5 style: real group headings, search-icon input with
 * clear control, a live preview pane on the right (desktop only, fixed height),
 * persisted recent items, and unified docs/FAQ/blog search alongside navigation
 * / VPS / invoices / tickets / users.
 *
 * All previous keyboard behavior is preserved:
 *  - Cmd/Ctrl+K toggle (handled in AppLayout)
 *  - Alt+letter section jumps inside the open dialog
 *  - Arrow / Enter / Escape via cmdk + Radix
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useCommandState } from "cmdk";
import {
  Activity,
  BookOpen,
  Building2,
  Check,
  Code2,
  Container,
  CreditCard,
  FileText,
  Globe,
  HelpCircle,
  Home,
  Key,
  LifeBuoy,
  Loader2,
  type LucideIcon,
  MessageCircle,
  Moon,
  Server,
  Settings,
  Sun,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import { apiClient } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/hooks/useTheme";
import { useHostingStatus, useVpsProductStatus } from "@/hooks/useHosting";
import { usePlatformStatus } from "@/hooks/usePlatform";
import { getAdminNavSections } from "@/lib/adminNavigation";
import { useRecentCommands } from "@/hooks/useRecentCommands";

import { CommandPreview } from "./command-palette/CommandPreview";
import {
  formatCurrencyValue,
  formatRelativeTime,
  formatRoleLabel,
  formatTicketPriorityLabel,
  formatTicketStatusLabel,
  getTicketPriorityClass,
  getTicketStatusClass,
  getVpsStatusColor,
} from "./command-palette/commandHelpers";
import type {
  CommandPaletteGroup,
  CommandPaletteItem,
} from "./command-palette/types";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/* ─── Data shapes (lazy-fetched on first open) ─────────────────────────── */

interface VpsRow {
  id: string;
  label: string;
  status: string;
  ipv4: string;
  regionLabel?: string;
  planType?: string;
}

interface InvoiceRow {
  id: string;
  invoiceNumber: string | null;
  totalAmount: number;
  currency: string;
  createdAt: string;
}

interface TicketRow {
  id: string;
  subject: string;
  status: string;
  priority: string;
  createdAt: string;
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface DocArticle {
  id: string;
  title: string;
  slug: string;
  summary?: string;
  categorySlug: string;
  categoryName: string;
}

interface FaqEntry {
  id: string;
  question: string;
  answer: string;
  categoryName: string;
}

interface BlogPostLite {
  id: string;
  title: string;
  slug: string;
  excerpt?: string;
  publishedYear?: number;
}

/* ─── Constants ─────────────────────────────────────────────────────────── */

const COMMAND_PALETTE_INVOICE_LIMIT = 5;
const COMMAND_PALETTE_TICKET_LIMIT = 5;
const COMMAND_PALETTE_USER_LIMIT = 5;
const COMMAND_PALETTE_KB_LIMIT = 8;

/* ─── Active-item preview wrapper (must live inside <Command>) ──────────── */

function ActiveItemPreview({
  items,
}: {
  items: CommandPaletteItem[];
}) {
  const activeValue = useCommandState((state) => state.value) as string;
  const active = useMemo(
    () => items.find((item) => item.value === activeValue),
    [items, activeValue],
  );
  return <CommandPreview item={active} />;
}

/* ─── Main component ────────────────────────────────────────────────────── */

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isImpersonating } = useAuth();
  const { data: hostingStatus } = useHostingStatus();
  const { data: vpsProductStatus } = useVpsProductStatus();
  const { data: platformStatus } = usePlatformStatus();
  const { isDark, toggleTheme } = useTheme();
  const { items: recentItems, record } = useRecentCommands();

  const isAdmin = useMemo(
    () => (user?.role || "").toLowerCase() === "admin" && !isImpersonating,
    [isImpersonating, user?.role],
  );
  const isAdminRoute = useMemo(
    () => location.pathname.startsWith("/admin"),
    [location.pathname],
  );
  const isMac = useMemo(() => {
    if (typeof navigator === "undefined") return false;
    return /Mac|iPhone|iPod|iPad/.test(navigator.platform);
  }, []);

  /* ── Lazy data ── */
  const [dataLoaded, setDataLoaded] = useState(false);
  const [vpsRows, setVpsRows] = useState<VpsRow[]>([]);
  const [vpsLoading, setVpsLoading] = useState(false);
  const [invoiceRows, setInvoiceRows] = useState<InvoiceRow[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [ticketRows, setTicketRows] = useState<TicketRow[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(false);
  const [userRows, setUserRows] = useState<UserRow[]>([]);
  const [adminUserRows, setAdminUserRows] = useState<UserRow[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [docArticles, setDocArticles] = useState<DocArticle[]>([]);
  const [faqEntries, setFaqEntries] = useState<FaqEntry[]>([]);
  const [blogPosts, setBlogPosts] = useState<BlogPostLite[]>([]);
  const [kbLoading, setKbLoading] = useState(false);

  /* ── Fetchers (same logic as the previous AppLayout inline impl) ── */

  const fetchVps = useCallback(async () => {
    if (!vpsProductStatus?.enabled) {
      setVpsRows([]);
      setVpsLoading(false);
      return;
    }
    setVpsLoading(true);
    try {
      const payload = await apiClient.get<{ instances: any[]; error?: string }>("/vps");
      const rows: VpsRow[] = (payload.instances || []).map((i: any) => ({
        id: i.id,
        label: i.label,
        status:
          ((i.status as any) || "provisioning") === "offline"
            ? "stopped"
            : (i.status as any) || "provisioning",
        ipv4: i.ip_address || "",
        regionLabel: i.region_label || undefined,
        planType: i.configuration?.type || i.plan_specs?.label || undefined,
      }));
      setVpsRows(rows);
    } catch (error) {
      console.error("Failed to load VPS instances:", error);
    } finally {
      setVpsLoading(false);
    }
  }, [vpsProductStatus?.enabled]);

  const fetchInvoices = useCallback(async () => {
    setInvoicesLoading(true);
    try {
      const payload = await apiClient.get<{ invoices: any[]; error?: string }>(
        `/invoices?limit=${COMMAND_PALETTE_INVOICE_LIMIT}`,
      );
      const rows: InvoiceRow[] = (payload.invoices || [])
        .slice(0, COMMAND_PALETTE_INVOICE_LIMIT)
        .map((invoice: any) => ({
          id: invoice.id,
          invoiceNumber: invoice.invoiceNumber ?? invoice.invoice_number ?? null,
          totalAmount: Number(invoice.totalAmount ?? invoice.total_amount ?? 0),
          currency: invoice.currency || "USD",
          createdAt: invoice.createdAt ?? invoice.created_at ?? "",
        }));
      setInvoiceRows(rows);
    } catch (error) {
      console.error("Failed to load invoices:", error);
    } finally {
      setInvoicesLoading(false);
    }
  }, []);

  const fetchTickets = useCallback(async () => {
    if (!isAdmin) {
      setTicketRows([]);
      return;
    }
    setTicketsLoading(true);
    try {
      const payload = await apiClient.get<{ tickets: any[]; error?: string }>(
        `/admin/tickets?limit=${COMMAND_PALETTE_TICKET_LIMIT}&sort=updated_at_desc`,
      );
      const rows: TicketRow[] = (payload.tickets || [])
        .slice(0, COMMAND_PALETTE_TICKET_LIMIT)
        .map((ticket: any) => ({
          id: ticket.id,
          subject: ticket.subject,
          status: ticket.status,
          priority: ticket.priority,
          createdAt: ticket.updated_at ?? ticket.created_at ?? "",
        }));
      setTicketRows(rows);
    } catch (error) {
      console.error("Failed to load admin tickets:", error);
    } finally {
      setTicketsLoading(false);
    }
  }, [isAdmin]);

  const fetchUsers = useCallback(async () => {
    if (!isAdmin) {
      setUserRows([]);
      setAdminUserRows([]);
      return;
    }
    setUsersLoading(true);
    try {
      // Two role-scoped limited calls so Team + Users each get up to N rows
      // without pulling the full unbounded admin user list.
      const mapUser = (u: any): UserRow => ({
        id: u.id,
        name: u.name || u.email,
        email: u.email,
        role: u.role,
      });
      const [adminsPayload, usersPayload] = await Promise.all([
        apiClient.get<{ users: any[]; error?: string }>(
          `/admin/users?limit=${COMMAND_PALETTE_USER_LIMIT}&role=admin`,
        ),
        apiClient.get<{ users: any[]; error?: string }>(
          `/admin/users?limit=${COMMAND_PALETTE_USER_LIMIT}&role=user`,
        ),
      ]);
      setAdminUserRows(
        (adminsPayload.users || []).slice(0, COMMAND_PALETTE_USER_LIMIT).map(mapUser),
      );
      setUserRows(
        (usersPayload.users || []).slice(0, COMMAND_PALETTE_USER_LIMIT).map(mapUser),
      );
    } catch (error) {
      console.error("Failed to load admin users:", error);
    } finally {
      setUsersLoading(false);
    }
  }, [isAdmin]);

  const fetchKnowledgeBase = useCallback(async () => {
    setKbLoading(true);
    try {
      const [docsRes, faqRes, blogRes] = await Promise.allSettled([
        apiClient.get<{ categories?: any[] }>("/documentation/categories?include=articles"),
        apiClient.get<{ categories?: any[] }>("/faq/categories"),
        apiClient.get<{ posts?: any[] }>("/blog/posts?limit=12"),
      ]);

      if (docsRes.status === "fulfilled") {
        const articles: DocArticle[] = [];
        for (const cat of docsRes.value.categories || []) {
          for (const article of cat.articles || []) {
            articles.push({
              id: article.id,
              title: article.title,
              slug: article.slug,
              summary: article.summary || undefined,
              categorySlug: cat.slug,
              categoryName: cat.name,
            });
          }
        }
        setDocArticles(articles);
      }

      if (faqRes.status === "fulfilled") {
        const entries: FaqEntry[] = [];
        for (const cat of faqRes.value.categories || []) {
          for (const item of cat.items || []) {
            entries.push({
              id: item.id,
              question: item.question,
              answer: item.answer || "",
              categoryName: cat.name,
            });
          }
        }
        setFaqEntries(entries);
      }

      if (blogRes.status === "fulfilled") {
        setBlogPosts(
          (blogRes.value.posts || []).map((post: any) => ({
            id: post.id,
            title: post.title,
            slug: post.slug,
            excerpt: post.excerpt || undefined,
            publishedYear: post.published_year,
          })),
        );
      }
    } catch (error) {
      console.error("Failed to load knowledge base:", error);
    } finally {
      setKbLoading(false);
    }
  }, []);

  /* ── Lazy-load on first open ── */
  useEffect(() => {
    if (open && !dataLoaded) {
      setDataLoaded(true);
      fetchVps();
      fetchInvoices();
      fetchKnowledgeBase();
      if (isAdmin) {
        fetchTickets();
        fetchUsers();
      }
    }
  }, [open, dataLoaded, isAdmin, fetchVps, fetchInvoices, fetchKnowledgeBase, fetchTickets, fetchUsers]);

  /* ── Navigation handlers (navigate + close + record recent) ── */

  const go = useCallback(
    (href: string, opts?: { type?: string; label?: string }) => {
      navigate(href);
      record({
        type: opts?.type ?? "navigation",
        label: opts?.label ?? href,
        href,
      });
      onOpenChange(false);
    },
    [navigate, onOpenChange, record],
  );

  const handleTicketSelect = useCallback(
    (ticketId: string, subject: string) => {
      const href = isAdmin
        ? `/admin/support?ticketId=${encodeURIComponent(ticketId)}`
        : `/support`;
      go(href, { type: "ticket", label: subject });
    },
    [go, isAdmin],
  );

  const handleUserSelect = useCallback(
    (userId: string, name: string) => {
      go(`/admin/customers/users/${userId}`, { type: "user", label: name });
    },
    [go],
  );

  const handleInvoiceSelect = useCallback(
    (invoiceId: string, label: string) => {
      go(`/billing/invoice/${invoiceId}`, { type: "invoice", label });
    },
    [go],
  );

  /* ── Navigation item definitions ── */

  const adminSectionShortcuts = useMemo(() => buildAdminSectionShortcuts(isMac), [isMac]);

  const adminNetworkingItems = useMemo<NavItemData[]>(
    () => ADMIN_NETWORKING_ITEMS(isMac),
    [isMac],
  );

  const adminNavItems = useMemo<NavItemData[]>(() => {
    const hostingEnabled = hostingStatus?.enabled !== false;
    const sections = getAdminNavSections(hostingEnabled).map((section) => ({
      icon: section.icon ?? Settings,
      label: section.title,
      href: section.path,
      ...(adminSectionShortcuts[section.id] ?? {}),
    }));
    return [
      {
        icon: Home,
        label: "Admin Dashboard",
        href: "/admin",
        shortcut: isMac ? "⌥D" : "Alt+D",
        shortcutKey: "d",
        requiresAlt: true,
      },
      ...sections,
      ...adminNetworkingItems,
    ];
  }, [adminSectionShortcuts, adminNetworkingItems, hostingStatus?.enabled, isMac]);

  const userNavItems = useMemo<NavItemData[]>(
    () => USER_NAV_ITEMS(isMac, {
      vps: vpsProductStatus?.enabled,
      hosting: hostingStatus?.enabled,
      platform: platformStatus?.enabled,
    }),
    [isMac, vpsProductStatus?.enabled, hostingStatus?.enabled, platformStatus?.enabled],
  );

  const navItems = useMemo<NavItemData[]>(
    () => (isAdminRoute ? adminNavItems : userNavItems),
    [isAdminRoute, adminNavItems, userNavItems],
  );

  const actionItems = useMemo(
    () => [
      {
        label: "Toggle theme",
        description: isDark ? "Switch to light mode" : "Switch to dark mode",
        shortcut: isMac ? "⌥L" : "Alt+L",
        shortcutKey: "l",
        onSelect: () => toggleTheme(),
        icon: (isDark ? Sun : Moon) as LucideIcon,
        requiresAlt: true,
      },
    ],
    [isDark, toggleTheme, isMac],
  );

  /* ── Alt+letter shortcut listener (relocated from AppLayout) ── */
  useEffect(() => {
    if (!open) return;

    const handleShortcut = (event: KeyboardEvent) => {
      const pressedKey = event.key.toLowerCase();
      const matchesModifiers = (item: { requiresShift?: boolean; requiresAlt?: boolean }) => {
        const needsShift = item.requiresShift === true;
        const needsAlt = item.requiresAlt === true;
        const modifierActive = needsAlt
          ? event.altKey && !event.ctrlKey && !event.metaKey
          : (isMac ? event.metaKey : event.ctrlKey) && !event.altKey;
        if (!modifierActive) return false;
        if (needsShift !== event.shiftKey) return false;
        return true;
      };

      const navMatch = navItems.find(
        (item) => item.shortcutKey && item.shortcutKey === pressedKey && matchesModifiers(item),
      );
      if (navMatch) {
        event.preventDefault();
        event.stopPropagation();
        if (typeof event.stopImmediatePropagation === "function") {
          event.stopImmediatePropagation();
        }
        go(navMatch.href, { type: "navigation", label: navMatch.label });
        return;
      }

      const actionMatch = actionItems.find(
        (item) => item.shortcutKey === pressedKey && matchesModifiers(item),
      );
      if (actionMatch) {
        event.preventDefault();
        event.stopPropagation();
        if (typeof event.stopImmediatePropagation === "function") {
          event.stopImmediatePropagation();
        }
        actionMatch.onSelect();
        onOpenChange(false);
      }
    };

    document.addEventListener("keydown", handleShortcut, true);
    return () => document.removeEventListener("keydown", handleShortcut, true);
  }, [open, navItems, actionItems, go, onOpenChange, isMac]);

  /* ── Build the typed item registry ── */

  const allItems = useMemo<CommandPaletteItem[]>(() => {
    const items: CommandPaletteItem[] = [];

    for (const nav of navItems) {
      items.push({
        id: `nav-${nav.href}`,
        type: "navigation",
        label: nav.label,
        value: nav.label,
        onSelect: () => go(nav.href, { type: "navigation", label: nav.label }),
        icon: nav.icon,
        href: nav.href,
        shortcut: nav.shortcut,
        shortcutKey: nav.shortcutKey,
        requiresShift: nav.requiresShift,
        requiresAlt: nav.requiresAlt,
      });
    }

    for (const vps of vpsRows) {
      items.push({
        id: `vps-${vps.id}`,
        type: "vps",
        label: vps.label,
        value: `${vps.label} ${vps.status} ${vps.ipv4} ${vps.regionLabel ?? ""} ${vps.id}`,
        onSelect: () => go(`/vps/${vps.id}`, { type: "vps", label: vps.label }),
        icon: Server,
        href: `/vps/${vps.id}`,
        status: vps.status,
        ipv4: vps.ipv4,
        regionLabel: vps.regionLabel,
        planType: vps.planType,
      });
    }

    for (const inv of invoiceRows) {
      const label = inv.invoiceNumber ? `Invoice #${inv.invoiceNumber}` : `Invoice ${inv.id}`;
      items.push({
        id: `inv-${inv.id}`,
        type: "invoice",
        label,
        value: `${label} ${inv.invoiceNumber ?? ""} ${formatCurrencyValue(inv.totalAmount, inv.currency)} ${inv.id}`,
        onSelect: () => handleInvoiceSelect(inv.id, label),
        icon: FileText,
        href: `/billing/invoice/${inv.id}`,
        invoiceNumber: inv.invoiceNumber,
        totalAmount: inv.totalAmount,
        currency: inv.currency,
        createdAt: inv.createdAt,
      });
    }

    for (const ticket of ticketRows) {
      items.push({
        id: `ticket-${ticket.id}`,
        type: "ticket",
        label: ticket.subject || `Ticket ${ticket.id}`,
        value: `${ticket.subject} ${ticket.status} ${ticket.priority} ${ticket.id}`,
        onSelect: () => handleTicketSelect(ticket.id, ticket.subject || `Ticket ${ticket.id}`),
        icon: LifeBuoy,
        href: isAdmin ? `/admin/support?ticketId=${ticket.id}` : "/support",
        subject: ticket.subject,
        status: ticket.status,
        priority: ticket.priority,
        createdAt: ticket.createdAt,
      });
    }

    for (const adminUser of adminUserRows) {
      items.push({
        id: `admin-user-${adminUser.id}`,
        type: "admin-user",
        label: adminUser.name || adminUser.email,
        value: `${adminUser.name} ${adminUser.email} ${adminUser.id}`,
        onSelect: () => handleUserSelect(adminUser.id, adminUser.name || adminUser.email),
        icon: Settings,
        href: `/admin/customers/users/${adminUser.id}`,
        name: adminUser.name,
        email: adminUser.email,
        role: adminUser.role,
      });
    }

    for (const regUser of userRows) {
      items.push({
        id: `user-${regUser.id}`,
        type: "user",
        label: regUser.name || regUser.email,
        value: `${regUser.name} ${regUser.email} ${regUser.id}`,
        onSelect: () => handleUserSelect(regUser.id, regUser.name || regUser.email),
        icon: Building2,
        href: `/admin/customers/users/${regUser.id}`,
        name: regUser.name,
        email: regUser.email,
        role: regUser.role,
      });
    }

    for (const article of docArticles.slice(0, COMMAND_PALETTE_KB_LIMIT)) {
      const href = `/docs/${article.categorySlug}/${article.slug}`;
      items.push({
        id: `doc-${article.id}`,
        type: "doc",
        label: article.title,
        value: `${article.title} ${article.categoryName} ${article.summary ?? ""}`,
        onSelect: () => go(href, { type: "doc", label: article.title }),
        icon: BookOpen,
        description: article.categoryName,
        snippet: article.summary,
        href,
      });
    }

    for (const faq of faqEntries.slice(0, COMMAND_PALETTE_KB_LIMIT)) {
      items.push({
        id: `faq-${faq.id}`,
        type: "faq",
        label: faq.question,
        value: `${faq.question} ${faq.categoryName} ${faq.answer.slice(0, 200)}`,
        onSelect: () => go("/faq", { type: "faq", label: faq.question }),
        icon: HelpCircle,
        description: faq.categoryName,
        snippet: faq.answer,
        href: "/faq",
      });
    }

    for (const post of blogPosts.slice(0, COMMAND_PALETTE_KB_LIMIT)) {
      const href = post.publishedYear
        ? `/blog/${post.publishedYear}/${post.slug}`
        : `/blog`;
      items.push({
        id: `blog-${post.id}`,
        type: "blog",
        label: post.title,
        value: `${post.title} ${post.excerpt ?? ""} ${post.slug}`,
        onSelect: () => go(href, { type: "blog", label: post.title }),
        icon: FileText,
        snippet: post.excerpt,
        href,
      });
    }

    for (const action of actionItems) {
      items.push({
        id: `action-${action.shortcutKey}`,
        type: "action",
        label: action.label,
        value: action.label,
        onSelect: () => {
          action.onSelect();
          onOpenChange(false);
        },
        icon: action.icon,
        description: action.description,
        shortcut: action.shortcut,
        shortcutKey: action.shortcutKey,
        requiresAlt: action.requiresAlt,
      });
    }

    return items;
  }, [
    navItems,
    vpsRows,
    invoiceRows,
    ticketRows,
    adminUserRows,
    userRows,
    docArticles,
    faqEntries,
    blogPosts,
    actionItems,
    go,
    handleInvoiceSelect,
    handleTicketSelect,
    handleUserSelect,
    isAdmin,
    onOpenChange,
  ]);

  /* ── Recent items (only when no search query) ── */
  const recentCommandItems = useMemo<CommandPaletteItem[]>(() => {
    return recentItems.map((entry, i) => ({
      id: `recent-${entry.href}-${i}`,
      type: "recent" as const,
      label: entry.label,
      value: entry.label,
      onSelect: () => go(entry.href, { type: entry.type, label: entry.label }),
      icon: recentIconForType(entry.type),
      href: entry.href,
      timestamp: entry.timestamp,
    }));
  }, [recentItems, go]);

  /* ── Groups memo ── */
  const [searchQuery, setSearchQuery] = useState("");
  const hasQuery = searchQuery.trim().length > 0;

  // Reset query when the palette closes so reopening starts clean.
  useEffect(() => {
    if (!open) setSearchQuery("");
  }, [open]);

  const groups = useMemo<CommandPaletteGroup[]>(() => {
    const groups: CommandPaletteGroup[] = [];

    if (!hasQuery && recentCommandItems.length > 0) {
      groups.push({ heading: "Recent", items: recentCommandItems });
    }

    groups.push({
      heading: "Navigation",
      items: allItems.filter((i) => i.type === "navigation"),
    });

    const vpsItems = allItems.filter((i) => i.type === "vps");
    if (vpsProductStatus?.enabled && (vpsItems.length > 0 || vpsLoading)) {
      groups.push({ heading: "VPS", items: vpsItems });
    }

    const invoiceItems = allItems.filter((i) => i.type === "invoice");
    if (invoiceItems.length > 0 || invoicesLoading) {
      groups.push({ heading: "Invoices", items: invoiceItems });
    }

    const ticketItems = allItems.filter((i) => i.type === "ticket");
    if (isAdmin && (ticketItems.length > 0 || ticketsLoading)) {
      groups.push({ heading: "Tickets", items: ticketItems });
    }

    const adminUserItems = allItems.filter((i) => i.type === "admin-user");
    if (isAdmin && (adminUserItems.length > 0 || usersLoading)) {
      groups.push({ heading: "Team", items: adminUserItems });
    }

    const regularUserItems = allItems.filter((i) => i.type === "user");
    if (isAdmin && regularUserItems.length > 0) {
      groups.push({ heading: "Users", items: regularUserItems });
    }

    const kbItems = allItems.filter(
      (i) => i.type === "doc" || i.type === "faq" || i.type === "blog",
    );
    if (kbItems.length > 0 || kbLoading) {
      groups.push({ heading: "Knowledge base", items: kbItems });
    }

    groups.push({
      heading: "Actions",
      items: allItems.filter((i) => i.type === "action"),
    });

    return groups.filter((g) => g.items.length > 0 || g.heading === "Navigation");
  }, [
    hasQuery,
    recentCommandItems,
    allItems,
    vpsProductStatus?.enabled,
    vpsLoading,
    invoicesLoading,
    isAdmin,
    ticketsLoading,
    usersLoading,
    kbLoading,
  ]);

  const handleSearchChange = useCallback((value: string) => {
    setSearchQuery(value);
  }, []);

  const handleSearchClear = useCallback(() => {
    setSearchQuery("");
  }, []);

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      className="sm:max-w-4xl"
      showCloseButton
      footer={<CommandFooter />}
    >
      <CommandInput
        placeholder="Search navigation, VPS, invoices, docs…"
        value={searchQuery}
        onValueChange={handleSearchChange}
        showClear={hasQuery}
        onClear={handleSearchClear}
      />
      {/* Fixed desktop height matches 7ovr search-5 so the preview column is always filled */}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden sm:h-[min(420px,calc(85dvh-8.5rem))] sm:grid-cols-[1fr_minmax(280px,42%)]">
        {/* max-h-none is safe: CommandDialog caps the shell; list fills remaining height and scrolls */}
        <CommandList className="min-h-0 max-h-none border-border sm:border-r">
          <CommandEmpty className="text-sm text-muted-foreground">
            No matches found.
          </CommandEmpty>
          {groups.map((group, index) => (
            <div key={group.heading}>
              {index > 0 && <CommandSeparator />}
              <CommandGroup heading={group.heading}>
                {group.items.map((item) => (
                  <CommandRow key={item.id} item={item} query={searchQuery} />
                ))}
                {group.heading === "VPS" && vpsLoading && (
                  <LoadingRow label="Loading VPS instances…" />
                )}
                {group.heading === "Invoices" && invoicesLoading && (
                  <LoadingRow label="Loading invoices…" />
                )}
                {group.heading === "Tickets" && ticketsLoading && (
                  <LoadingRow label="Loading support tickets…" />
                )}
                {(group.heading === "Team" || group.heading === "Users") && usersLoading && (
                  <LoadingRow label="Loading users…" />
                )}
                {group.heading === "Knowledge base" && kbLoading && (
                  <LoadingRow label="Loading knowledge base…" />
                )}
              </CommandGroup>
            </div>
          ))}
        </CommandList>
        <ActiveItemPreview items={[...recentCommandItems, ...allItems]} />
      </div>
    </CommandDialog>
  );
}

/* ─── Row renderer ──────────────────────────────────────────────────────── */

function CommandRow({
  item,
  query,
}: {
  item: CommandPaletteItem;
  query: string;
}) {
  const Icon = item.icon;
  return (
    <CommandItem
      value={item.value}
      onSelect={item.onSelect}
      className="flex items-center gap-2.5"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground group-data-selected/command-item:text-primary" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm text-foreground">
          <HighlightMatch text={item.label} query={query} />
        </span>
        <RowMeta item={item} />
      </div>
      {item.shortcut && <CommandShortcut>{item.shortcut}</CommandShortcut>}
      <Check
        className="ml-1 size-3.5 shrink-0 opacity-0 group-data-[selected=true]/command-item:opacity-100"
        aria-hidden="true"
      />
    </CommandItem>
  );
}

/** Wrap case-insensitive query matches in a muted mark (7ovr search-5). */
function HighlightMatch({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;

  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  const nodes: ReactNode[] = [];
  let start = 0;
  let idx = lower.indexOf(needle, start);
  let key = 0;

  while (idx !== -1) {
    if (idx > start) {
      nodes.push(text.slice(start, idx));
    }
    nodes.push(
      <mark
        key={`m-${key++}`}
        className="bg-foreground/15 text-inherit"
      >
        {text.slice(idx, idx + needle.length)}
      </mark>,
    );
    start = idx + needle.length;
    idx = lower.indexOf(needle, start);
  }

  if (start < text.length) {
    nodes.push(text.slice(start));
  }

  return <>{nodes}</>;
}

function RowMeta({ item }: { item: CommandPaletteItem }) {
  switch (item.type) {
    case "vps":
      return (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className={cn("px-1.5 py-0.5 text-[10px] font-medium", getVpsStatusColor(item.status))}>
            {item.status}
          </span>
          {item.ipv4 && <span className="font-mono text-[11px]">{item.ipv4}</span>}
          {item.regionLabel && <span>{item.regionLabel}</span>}
        </div>
      );
    case "invoice":
      return (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{formatCurrencyValue(item.totalAmount, item.currency)}</span>
          <span>{formatRelativeTime(item.createdAt)}</span>
        </div>
      );
    case "ticket":
      return (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="outline" className={cn("px-1.5 py-0.5 text-[10px]", getTicketStatusClass(item.status))}>
            {formatTicketStatusLabel(item.status)}
          </Badge>
          <Badge variant="outline" className={cn("px-1.5 py-0.5 text-[10px]", getTicketPriorityClass(item.priority))}>
            {formatTicketPriorityLabel(item.priority)}
          </Badge>
          <span>{formatRelativeTime(item.createdAt)}</span>
        </div>
      );
    case "user":
    case "admin-user":
      return (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="max-w-[200px] truncate">{item.email}</span>
          <Badge variant="outline" className="px-1.5 py-0.5 text-[10px] border-muted-foreground/25 text-muted-foreground">
            {formatRoleLabel(item.role)}
          </Badge>
        </div>
      );
    case "doc":
    case "faq":
    case "blog":
      return item.description ? (
        <span className="truncate text-xs text-muted-foreground">{item.description}</span>
      ) : null;
    case "recent":
      return (
        <span className="text-xs text-muted-foreground">{formatRelativeTime(item.timestamp)}</span>
      );
    case "action":
      return item.description ? (
        <span className="truncate text-xs text-muted-foreground">{item.description}</span>
      ) : null;
    default:
      return null;
  }
}

function LoadingRow({ label }: { label: string }) {
  return (
    <CommandItem disabled>
      <Loader2 className="size-4 animate-spin text-muted-foreground" />
      <span className="text-sm text-muted-foreground">{label}</span>
    </CommandItem>
  );
}

function CommandFooter() {
  return (
    <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <span className="inline-flex items-center gap-1.5">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          Navigate
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>↵</Kbd>
          Open
        </span>
      </div>
      <CommandResultCount />
    </div>
  );
}

/** Filtered item count from cmdk (search-5 right-side "N Results"). */
function CommandResultCount() {
  const count = useCommandState((state) => state.filtered.count);
  const label = count === 1 ? "Result" : "Results";
  return (
    <span className="tabular-nums text-muted-foreground">
      {count} {label}
    </span>
  );
}

/* ─── Navigation item data + factory helpers ────────────────────────────── */

interface NavItemData {
  icon: LucideIcon;
  label: string;
  href: string;
  shortcut?: string;
  shortcutKey?: string;
  requiresShift?: boolean;
  requiresAlt?: boolean;
}

function recentIconForType(type: string): LucideIcon {
  switch (type) {
    case "vps":
      return Server;
    case "invoice":
      return FileText;
    case "ticket":
      return LifeBuoy;
    case "user":
      return Building2;
    case "doc":
      return BookOpen;
    case "faq":
      return HelpCircle;
    case "blog":
      return FileText;
    default:
      return Activity;
  }
}

function USER_NAV_ITEMS(
  isMac: boolean,
  flags: { vps?: boolean; hosting?: boolean; platform?: boolean },
): NavItemData[] {
  const m = (combo: string) => (isMac ? combo.replace("Alt+", "⌥") : combo);
  return [
    { icon: Home, label: "Dashboard", href: "/dashboard", shortcut: m("Alt+D"), shortcutKey: "d", requiresAlt: true },
    ...(flags.vps
      ? [{ icon: Server, label: "VPS Instances", href: "/vps", shortcut: m("Alt+V"), shortcutKey: "v", requiresAlt: true } as NavItemData]
      : []),
    { icon: Building2, label: "Organizations", href: "/organizations", shortcut: m("Alt+O"), shortcutKey: "o", requiresAlt: true },
    { icon: FileText, label: "Notes", href: "/notes", shortcut: m("Alt+N"), shortcutKey: "n", requiresAlt: true },
    ...(flags.hosting
      ? [
          { icon: Globe, label: "Web Hosting", href: "/hosting", shortcut: m("Alt+H"), shortcutKey: "h", requiresAlt: true } as NavItemData,
          { icon: Globe, label: "Create Hosting", href: "/hosting/store", shortcut: m("Alt+Shift+H"), shortcutKey: "h", requiresShift: true, requiresAlt: true } as NavItemData,
        ]
      : []),
    ...(flags.platform
      ? [
          { icon: Container, label: "App Platform", href: "/app-platform", shortcut: m("Alt+G"), shortcutKey: "g", requiresAlt: true } as NavItemData,
          { icon: Container, label: "New App Server", href: "/app-platform/new", shortcut: m("Alt+Shift+G"), shortcutKey: "g", requiresShift: true, requiresAlt: true } as NavItemData,
        ]
      : []),
    ...(flags.vps
      ? [{ icon: Key, label: "SSH Keys", href: "/ssh-keys", shortcut: m("Alt+K"), shortcutKey: "k", requiresAlt: true } as NavItemData]
      : []),
    { icon: CreditCard, label: "Billing", href: "/billing", shortcut: m("Alt+B"), shortcutKey: "b", requiresAlt: true },
    { icon: Activity, label: "Activity", href: "/activity", shortcut: m("Alt+A"), shortcutKey: "a", requiresAlt: true },
    { icon: MessageCircle, label: "Support", href: "/support", shortcut: m("Alt+U"), shortcutKey: "u", requiresAlt: true },
    { icon: FileText, label: "Documentation", href: "/docs", shortcut: m("Alt+M"), shortcutKey: "m", requiresAlt: true },
    { icon: Code2, label: "API Docs", href: "/api-docs", shortcut: m("Alt+P"), shortcutKey: "p", requiresAlt: true },
    { icon: Settings, label: "Settings", href: "/settings", shortcut: m("Alt+S"), shortcutKey: "s", requiresAlt: true },
  ];
}

function ADMIN_NETWORKING_ITEMS(isMac: boolean): NavItemData[] {
  const m = (combo: string) => (isMac ? combo.replace("Alt+", "⌥") : combo);
  return [
    { icon: Activity, label: "Reverse DNS", href: "/admin/compute/networking?tab=rdns", shortcut: m("Alt+Shift+N"), shortcutKey: "n", requiresShift: true, requiresAlt: true },
    { icon: Activity, label: "IP Addresses", href: "/admin/compute/networking?tab=ips", shortcut: m("Alt+I"), shortcutKey: "i", requiresAlt: true },
    { icon: Activity, label: "VLANs", href: "/admin/compute/networking?tab=vlans", shortcut: m("Alt+W"), shortcutKey: "w", requiresAlt: true },
    { icon: Activity, label: "Firewalls", href: "/admin/compute/networking?tab=firewalls", shortcut: m("Alt+H"), shortcutKey: "h", requiresAlt: true },
    { icon: Activity, label: "Assign IPs", href: "/admin/compute/networking?tab=assign", shortcut: m("Alt+Shift+I"), shortcutKey: "i", requiresShift: true, requiresAlt: true },
    { icon: Activity, label: "Share IPs", href: "/admin/compute/networking?tab=share", shortcut: m("Alt+Shift+H"), shortcutKey: "h", requiresShift: true, requiresAlt: true },
  ];
}

function buildAdminSectionShortcuts(isMac: boolean): Record<
  string,
  Pick<NavItemData, "shortcut" | "shortcutKey" | "requiresShift" | "requiresAlt">
> {
  const m = (combo: string) => (isMac ? combo.replace("Alt+", "⌥") : combo);
  return {
    support: { shortcut: m("Alt+U"), shortcutKey: "u", requiresAlt: true },
    servers: { shortcut: m("Alt+S"), shortcutKey: "s", requiresAlt: true },
    networking: { shortcut: m("Alt+N"), shortcutKey: "n", requiresAlt: true },
    "vps-plans": { shortcut: m("Alt+P"), shortcutKey: "p", requiresAlt: true },
    "ssh-keys": { shortcut: m("Alt+K"), shortcutKey: "k", requiresAlt: true },
    announcements: { shortcut: m("Alt+A"), shortcutKey: "a", requiresAlt: true },
    faq: { shortcut: m("Alt+F"), shortcutKey: "f", requiresAlt: true },
    documentation: { shortcut: m("Alt+Shift+D"), shortcutKey: "d", requiresShift: true, requiresAlt: true },
    contact: { shortcut: m("Alt+C"), shortcutKey: "c", requiresAlt: true },
    "email-templates": { shortcut: m("Alt+E"), shortcutKey: "e", requiresAlt: true },
    theme: { shortcut: m("Alt+T"), shortcutKey: "t", requiresAlt: true },
    security: { shortcut: m("Alt+R"), shortcutKey: "r", requiresAlt: true },
    users: { shortcut: m("Alt+M"), shortcutKey: "m", requiresAlt: true },
    organizations: { shortcut: m("Alt+O"), shortcutKey: "o", requiresAlt: true },
    billing: { shortcut: m("Alt+B"), shortcutKey: "b", requiresAlt: true },
    "egress-credits": { shortcut: m("Alt+G"), shortcutKey: "g", requiresAlt: true },
    stackscripts: { shortcut: m("Alt+Shift+S"), shortcutKey: "s", requiresShift: true, requiresAlt: true },
    providers: { shortcut: m("Alt+V"), shortcutKey: "v", requiresAlt: true },
    regions: { shortcut: m("Alt+Shift+R"), shortcutKey: "r", requiresShift: true, requiresAlt: true },
    "category-mappings": { shortcut: m("Alt+Y"), shortcutKey: "y", requiresAlt: true },
    maintenance: { shortcut: m("Alt+Shift+M"), shortcutKey: "m", requiresShift: true, requiresAlt: true },
  };
}

