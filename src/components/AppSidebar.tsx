import * as React from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Activity,
  BookOpen,
  Building2,
  Check,
  ChevronRight,
  ChevronsUpDown,
  Cloud,
  Code2,
  Container,
  CreditCard,
  FileText,
  HardDrive,
  Key,
  LayoutDashboard,
  Network,
  Search,
  Server,
  Shield,
  X,
  type LucideIcon,
} from "lucide-react";

import {
  addDismissedId,
  ANNOUNCEMENT_DISMISSED_EVENT,
  getDismissedIds,
} from "@/components/AnnouncementBanner";
import { Logo } from "@/components/Logo";
import { NavUser } from "@/components/nav-user";
import { apiClient } from "@/lib/api";
import { BRAND_NAME } from "@/lib/brand";
import { buildAdminNavItems } from "@/lib/adminNavigation";
import {
  HOSTING_TAB_GROUPS,
  HOSTING_TABS,
  useHostingFirstBackup,
} from "@/lib/hostingTabs";
import { PLATFORM_TAB_GROUPS, PLATFORM_TABS } from "@/lib/platformTabs";
import { ValidationPatterns } from "@/lib/validation";
import { VPS_TAB_GROUPS, VPS_TABS } from "@/lib/vpsTabs";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { useHostingStatus, useVpsProductStatus } from "@/hooks/useHosting";
import { usePlatformStatus } from "@/hooks/usePlatform";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarSeparator,
  sidebarMenuButtonVariants,
  useSidebar,
} from "@/components/ui/sidebar";

interface AppSidebarProps extends React.ComponentProps<typeof Sidebar> {
  onOpenCommand?: () => void;
}

interface NavLeaf {
  title: string;
  url: string;
  isActive?: boolean;
  icon?: LucideIcon;
}

interface NavLeafGroup {
  label: string | null;
  items: NavLeaf[];
}

interface NavItem {
  title: string;
  url: string;
  icon: LucideIcon;
  isActive?: boolean;
  items?: NavLeaf[];
}

const itemClass = "h-7 px-2 text-xs [&>svg]:size-3.5";
const TOOLS_OPEN_STORAGE_KEY = "skypanel:sidebar-tools-open";

function Chevron({ open }: { open: boolean }) {
  return (
    <ChevronRight
      className={cn(
        "size-4 shrink-0 opacity-60 transition-transform duration-200",
        open && "rotate-90",
      )}
      aria-hidden="true"
    />
  );
}

export function AppSidebar({ onOpenCommand, ...props }: AppSidebarProps) {
  const location = useLocation();
  const { user, isImpersonating: authIsImpersonating, switchOrganization } =
    useAuth();
  const { state, isMobile } = useSidebar();
  const isCollapsed = !isMobile && state === "collapsed";
  const { data: hostingStatus } = useHostingStatus();
  const { data: vpsProductStatus } = useVpsProductStatus();
  const { data: platformStatus } = usePlatformStatus();

  const [accessibleOrgs, setAccessibleOrgs] = React.useState<
    { organization_id: string; organization_name: string }[]
  >([]);

  React.useEffect(() => {
    if (!user?.organizationId) return;
    let cancelled = false;
    apiClient
      .get<{ resources: { organization_id: string; organization_name: string }[] }>(
        "/organizations/resources",
      )
      .then((data) => {
        if (!cancelled) setAccessibleOrgs(data.resources || []);
      })
      .catch(() => {
        /* org switcher stays on the current org */
      });
    return () => {
      cancelled = true;
    };
  }, [user?.organizationId]);

  const handleOrgSwitch = React.useCallback(
    async (orgId: string) => {
      if (orgId === user?.organizationId) return;
      try {
        await switchOrganization(orgId);
        window.location.reload();
      } catch (err) {
        console.error("Failed to switch org:", err);
      }
    },
    [user?.organizationId, switchOrganization],
  );

  const pathname = location.pathname;
  const isDashboardActive = pathname === "/dashboard";
  const isVpsActive = pathname.startsWith("/vps");
  const isActivityActive = pathname.startsWith("/activity");
  const isBillingActive = pathname.startsWith("/billing");
  const isSshKeysActive = pathname.startsWith("/ssh-keys");
  const isVolumesActive = pathname.startsWith("/volumes");
  const isReservedIpsActive = pathname.startsWith("/reserved-ips");
  const isFirewallsActive = pathname.startsWith("/firewalls");
  const isNotesActive = pathname.startsWith("/notes");
  const isOrganizationsActive = pathname.startsWith("/organizations");
  const isApiDocsActive = pathname.startsWith("/api-docs");
  const isDocsActive = pathname.startsWith("/docs");
  const isToolsRouteActive =
    isNotesActive || isOrganizationsActive || isApiDocsActive || isDocsActive;
  const [toolsOpen, setToolsOpen] = React.useState(() => {
    try {
      return localStorage.getItem(TOOLS_OPEN_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  React.useEffect(() => {
    if (isToolsRouteActive) setToolsOpen(true);
  }, [isToolsRouteActive]);
  React.useEffect(() => {
    try {
      localStorage.setItem(TOOLS_OPEN_STORAGE_KEY, toolsOpen ? "1" : "0");
    } catch {
      // Storage unavailable (private mode); keep in-memory state only.
    }
  }, [toolsOpen]);
  const isHostingActive = pathname.startsWith("/hosting");
  const isPlatformActive = pathname.startsWith("/app-platform");
  const hostingServiceId = React.useMemo(() => {
    const match = pathname.match(/^\/hosting\/([^/]+)/);
    const candidate = match?.[1];
    return candidate && ValidationPatterns.uuid.test(candidate)
      ? candidate
      : undefined;
  }, [pathname]);
  const { hasFirstBackup } = useHostingFirstBackup(hostingServiceId);
  const vpsServiceId = React.useMemo(() => {
    const match = pathname.match(/^\/vps\/([^/]+)/);
    const candidate = match?.[1];
    return candidate && ValidationPatterns.uuid.test(candidate)
      ? candidate
      : undefined;
  }, [pathname]);
  const platformServiceId = React.useMemo(() => {
    const match = pathname.match(/^\/app-platform\/([^/]+)/);
    const candidate = match?.[1];
    if (!candidate || candidate === "new" || candidate === "store") {
      return undefined;
    }
    return ValidationPatterns.uuid.test(candidate) ? candidate : undefined;
  }, [pathname]);
  const isAdminRoute = pathname.startsWith("/admin") && !authIsImpersonating;

  const adminNavItems = React.useMemo(
    () =>
      isAdminRoute
        ? buildAdminNavItems(pathname, {
            hostingEnabled: hostingStatus?.enabled,
          })
        : [],
    [isAdminRoute, pathname, hostingStatus?.enabled],
  );

  const customerNavItems = React.useMemo<NavItem[]>(() => {
    if (isAdminRoute) return [];

    const items: NavItem[] = [
      {
        title: "Dashboard",
        url: "/dashboard",
        icon: LayoutDashboard,
        isActive: isDashboardActive,
      },
    ];

    if (vpsProductStatus?.enabled || platformStatus?.enabled) {
      const cloudItems: NavLeaf[] = [];
      if (vpsProductStatus?.enabled) {
        cloudItems.push({
          title: "VPS",
          url: "/vps",
          isActive: isVpsActive && !vpsServiceId,
          icon: Server,
        });
      }
      if (platformStatus?.enabled) {
        cloudItems.push({
          title: "App Platform",
          url: "/app-platform",
          isActive: isPlatformActive && !platformServiceId,
          icon: Container,
        });
      }
      cloudItems.push(
        {
          title: "Firewalls",
          url: "/firewalls",
          isActive: isFirewallsActive,
          icon: Shield,
        },
        {
          title: "Volumes",
          url: "/volumes",
          isActive: isVolumesActive,
          icon: HardDrive,
        },
      );
      if (vpsProductStatus?.enabled) {
        cloudItems.push(
          {
            title: "Reserved IPs",
            url: "/reserved-ips",
            isActive: isReservedIpsActive,
            icon: Network,
          },
          {
            title: "SSH Keys",
            url: "/ssh-keys",
            isActive: isSshKeysActive,
            icon: Key,
          },
        );
      }
      items.push({
        title: "Cloud",
        url: platformServiceId || !vpsProductStatus?.enabled
          ? "/app-platform"
          : "/vps",
        icon: Cloud,
        isActive:
          isVpsActive ||
          isSshKeysActive ||
          isVolumesActive ||
          isReservedIpsActive ||
          isFirewallsActive ||
          isPlatformActive,
        items: cloudItems,
      });
    }

    if (hostingStatus?.enabled) {
      items.push({
        title: "Web Hosting",
        url: "/hosting",
        icon: Server,
        isActive: isHostingActive,
      });
    }

    items.push(
      {
        title: "Activity",
        url: "/activity",
        icon: Activity,
        isActive: isActivityActive,
      },
      {
        title: "Billing",
        url: "/billing",
        icon: CreditCard,
        isActive: isBillingActive,
      },
      {
        title: "Blog",
        url: "/blog",
        icon: BookOpen,
        isActive: pathname.startsWith("/blog"),
      },
    );

    return items;
  }, [
    isAdminRoute,
    pathname,
    hostingStatus?.enabled,
    vpsProductStatus?.enabled,
    platformStatus?.enabled,
    isDashboardActive,
    isVpsActive,
    isPlatformActive,
    isFirewallsActive,
    isVolumesActive,
    isReservedIpsActive,
    isSshKeysActive,
    isHostingActive,
    isActivityActive,
    isBillingActive,
    vpsServiceId,
    platformServiceId,
  ]);

  const instanceGroup = React.useMemo<NavLeafGroup[] | null>(() => {
    const activeHostingTab = pathname.split("/")[3] ?? "overview";
    const activeVpsTab = pathname.split("/")[3] ?? "overview";
    const activePlatformTab = pathname.split("/")[3] ?? "overview";
    if (hostingServiceId) {
      return buildHostingInstanceGroups(
        hostingServiceId,
        activeHostingTab,
        hasFirstBackup,
      );
    }
    if (vpsServiceId) {
      return buildVpsInstanceGroups(vpsServiceId, activeVpsTab);
    }
    if (platformServiceId) {
      return buildPlatformInstanceGroups(platformServiceId, activePlatformTab);
    }
    return null;
  }, [pathname, hostingServiceId, vpsServiceId, platformServiceId, hasFirstBackup]);

  const instanceTitle = hostingServiceId
    ? "Hosting"
    : vpsServiceId
      ? "VPS"
      : platformServiceId
        ? "App Server"
        : null;
  const instanceParent =
    hostingServiceId
      ? { label: "All hosting", url: "/hosting" }
      : vpsServiceId
        ? { label: "All VPS", url: "/vps" }
        : platformServiceId
          ? { label: "All App Platform", url: "/app-platform" }
          : null;

  const displayName = user
    ? `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || user.email
    : "User";
  const userData = {
    name: displayName,
    email: user?.email || "",
    avatar: "/avatars/user.jpg",
    role: user?.role,
  };

  const workspaceSwitcher = (
    <WorkspaceSwitcher
      accessibleOrgs={accessibleOrgs}
      user={user}
      onOrgSwitch={handleOrgSwitch}
    />
  );
  const searchButton = onOpenCommand ? (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="w-full justify-start text-muted-foreground md:hidden"
      onClick={onOpenCommand}
    >
      <Search />
      Search...
      <span className="sr-only">⌘K</span>
    </Button>
  ) : null;
  const toolsNav = (
    <Collapsible open={toolsOpen || isCollapsed} onOpenChange={setToolsOpen}>
      <SidebarGroup className="p-0">
        <SidebarGroupLabel
          asChild
          className="w-full hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <CollapsibleTrigger>
            <span className="min-w-0 flex-1 truncate text-start">Tools</span>
            <Chevron open={toolsOpen} />
          </CollapsibleTrigger>
        </SidebarGroupLabel>
        <CollapsibleContent>
          <SidebarGroupContent>
            <SidebarMenu>
              <LeafItem
                title="Notes"
                url="/notes"
                icon={FileText}
                isActive={isNotesActive}
              />
              <LeafItem
                title="Organizations"
                url="/organizations"
                icon={Building2}
                isActive={isOrganizationsActive}
              />
              <LeafItem
                title="API Docs"
                url="/api-docs"
                icon={Code2}
                isActive={isApiDocsActive}
              />
              <LeafItem
                title="Documentation"
                url="/docs"
                icon={BookOpen}
                isActive={isDocsActive}
              />
            </SidebarMenu>
          </SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
  const chromeBorder = "border-sidebar-border/40";
  const accountFooter = (
    <SidebarFooter className={cn("border-t", chromeBorder)}>
      {!isAdminRoute ? <SidebarUpdateCard /> : null}
      {toolsNav}
      <SidebarSeparator className="mx-0" />
      <SidebarGroupLabel className="group-data-[collapsible=icon]:hidden">
        Account
      </SidebarGroupLabel>
      <NavUser user={userData} />
    </SidebarFooter>
  );

  const useNestedInstanceSidebar =
    Boolean(vpsServiceId || platformServiceId || hostingServiceId) &&
    !isMobile &&
    !isAdminRoute &&
    Boolean(instanceGroup) &&
    Boolean(instanceParent);
  const secondaryRailOpen = useNestedInstanceSidebar && state === "expanded";
  const showInstanceFlyout = !secondaryRailOpen;

  if (useNestedInstanceSidebar && instanceGroup && instanceParent && instanceTitle) {
    return (
      <Sidebar
        className="overflow-hidden *:data-[sidebar=sidebar]:flex-row"
        {...props}
        variant="inset"
        collapsible="icon"
      >
        <Sidebar
          collapsible="none"
          className="w-[calc(var(--sidebar-width-icon)+1px)]! border-r"
        >
          <div
            className="group flex size-full min-w-0 flex-col"
            data-collapsible="icon"
          >
            <SidebarHeader className={cn("border-b", chromeBorder)}>
              {workspaceSwitcher}
            </SidebarHeader>
            <SidebarContent role="navigation" aria-label="Primary">
              <CustomerNav
                items={customerNavItems}
                isCollapsed
                instanceTitle={instanceTitle}
                instanceParent={instanceParent}
                instanceGroups={instanceGroup}
                showInstanceGroup={false}
                showInstanceFlyout={showInstanceFlyout}
              />
            </SidebarContent>
            {accountFooter}
          </div>
        </Sidebar>
        <Sidebar collapsible="none" className="flex min-w-0 w-auto flex-1">
          <SidebarContent role="navigation" aria-label={instanceTitle}>
            <InstanceNav
              title={instanceTitle}
              parent={instanceParent}
              groups={instanceGroup}
            />
          </SidebarContent>
        </Sidebar>
      </Sidebar>
    );
  }

  return (
    <Sidebar
      {...props}
      variant="inset"
      collapsible="icon"
    >
      <SidebarHeader className={cn("border-b", chromeBorder)}>
        {workspaceSwitcher}
        {searchButton}
      </SidebarHeader>

      <SidebarContent role="navigation" aria-label="Primary">
        {isAdminRoute ? (
          <AdminNav items={adminNavItems} isCollapsed={isCollapsed} />
        ) : (
          <CustomerNav
            items={customerNavItems}
            isCollapsed={isCollapsed}
            instanceTitle={instanceTitle}
            instanceParent={instanceParent}
            instanceGroups={instanceGroup}
            showInstanceFlyout={showInstanceFlyout}
          />
        )}
      </SidebarContent>

      {accountFooter}
    </Sidebar>
  );
}

function SidebarUpdateCard() {
  const [announcement, setAnnouncement] = React.useState<{
    id: string;
    title: string;
    message: string;
    is_dismissable: boolean;
  } | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    apiClient
      .get<{
        announcements: {
          id: string;
          title: string;
          message: string;
          is_dismissable: boolean;
        }[];
      }>("/announcements")
      .then((data) => {
        const dismissed = getDismissedIds();
        const latest = data.announcements?.find(
          (item) => item.title && !dismissed.has(item.id),
        );
        if (!cancelled && latest) {
          setAnnouncement({
            id: latest.id,
            title: latest.title,
            message: latest.message ?? "",
            is_dismissable: Boolean(latest.is_dismissable),
          });
        }
      })
      .catch(() => {
        /* announcements are non-critical */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  React.useEffect(() => {
    const onDismissed = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (!id) return;
      setAnnouncement((current) => (current?.id === id ? null : current));
    };
    window.addEventListener(ANNOUNCEMENT_DISMISSED_EVENT, onDismissed);
    return () => {
      window.removeEventListener(ANNOUNCEMENT_DISMISSED_EVENT, onDismissed);
    };
  }, []);

  if (!announcement) return null;

  return (
    <div className="group-data-[collapsible=icon]:hidden rounded-lg border border-sidebar-border/40 bg-sidebar-accent/20 p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[10px] font-medium uppercase tracking-wider text-sidebar-foreground/50">
          UPDATE
        </p>
        {announcement.is_dismissable ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Dismiss announcement"
            onClick={() => addDismissedId(announcement.id)}
            className="-mr-1 -mt-1 size-6 shrink-0 text-sidebar-foreground/50 hover:bg-sidebar-accent hover:text-sidebar-foreground"
          >
            <X aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      <p className="mt-1 truncate text-sm font-medium text-sidebar-foreground">
        {announcement.title}
      </p>
      {announcement.message ? (
        <p className="mt-0.5 line-clamp-2 text-xs text-sidebar-foreground/70">
          {announcement.message}
        </p>
      ) : null}
    </div>
  );
}

function WorkspaceSwitcher({
  accessibleOrgs,
  user,
  onOrgSwitch,
}: {
  accessibleOrgs: { organization_id: string; organization_name: string }[];
  user: { organizationId?: string } | null;
  onOrgSwitch: (orgId: string) => void;
}) {
  const activeOrgName =
    accessibleOrgs.find((o) => o.organization_id === user?.organizationId)
      ?.organization_name || BRAND_NAME;

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        {accessibleOrgs.length > 1 ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              className={cn(
                sidebarMenuButtonVariants({ size: "lg" }),
                "aria-expanded:bg-sidebar-accent aria-expanded:text-sidebar-accent-foreground",
              )}
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/25 bg-primary/10">
                <Logo size="sm" />
              </div>
              <span className="grid min-w-0 flex-1 text-left leading-tight group-data-[collapsible=icon]:sr-only">
                <span className="truncate text-sm font-medium">
                  {activeOrgName}
                </span>
                <span className="truncate text-xs text-sidebar-foreground/70">
                  Organization
                </span>
              </span>
              <ChevronsUpDown className="ml-auto size-4 shrink-0 opacity-60 group-data-[collapsible=icon]:hidden" />
            </DropdownMenuTrigger>
            <DropdownMenuContent side="bottom" align="start" className="min-w-56">
              <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
              {accessibleOrgs.map((org) => (
                <DropdownMenuItem
                  key={org.organization_id}
                  onClick={() => onOrgSwitch(org.organization_id)}
                >
                  {org.organization_name}
                  {org.organization_id === user?.organizationId ? (
                    <Check className="ml-auto size-3.5" />
                  ) : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <SidebarMenuButton size="lg" asChild tooltip={BRAND_NAME}>
            <Link to="/dashboard">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/25 bg-primary/10">
                <Logo size="sm" />
              </div>
              <span className="grid min-w-0 flex-1 text-left leading-tight group-data-[collapsible=icon]:sr-only">
                <span className="truncate text-sm font-medium">{BRAND_NAME}</span>
                <span className="truncate text-xs text-sidebar-foreground/70">
                  Panel
                </span>
              </span>
            </Link>
          </SidebarMenuButton>
        )}
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function CustomerNav({
  items,
  isCollapsed,
  instanceTitle,
  instanceParent,
  instanceGroups,
  showInstanceGroup = true,
  showInstanceFlyout = true,
}: {
  items: NavItem[];
  isCollapsed: boolean;
  instanceTitle: string | null;
  instanceParent: { label: string; url: string } | null;
  instanceGroups: NavLeafGroup[] | null;
  showInstanceGroup?: boolean;
  showInstanceFlyout?: boolean;
}) {
  return (
    <>
      <SidebarGroup>
        <SidebarGroupLabel>Modules</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            {items.map((item) => {
              const hostingFlyout =
                showInstanceFlyout &&
                item.title === "Web Hosting" &&
                instanceTitle === "Hosting" &&
                instanceGroups
                  ? instanceGroups.flatMap((group) => group.items)
                  : undefined;
              const cloudFlyout =
                showInstanceFlyout &&
                item.title === "Cloud" &&
                (instanceTitle === "VPS" || instanceTitle === "App Server") &&
                instanceGroups
                  ? instanceGroups.flatMap((group) => group.items)
                  : undefined;

              if (item.items?.length) {
                return (
                  <NestedNavItem
                    key={item.title}
                    item={item}
                    isCollapsed={isCollapsed}
                    flyoutExtra={cloudFlyout}
                    flyoutExtraLabel={
                      cloudFlyout?.length ? instanceTitle ?? undefined : undefined
                    }
                  />
                );
              }

              if (isCollapsed && hostingFlyout?.length) {
                return (
                  <NestedNavItem
                    key={item.title}
                    item={{ ...item, items: hostingFlyout }}
                    isCollapsed
                  />
                );
              }

              return (
                <LeafItem
                  key={item.title}
                  title={item.title}
                  url={item.url}
                  icon={item.icon}
                  isActive={item.isActive}
                />
              );
            })}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>

      {showInstanceGroup &&
      instanceTitle &&
      instanceGroups &&
      instanceParent ? (
        <InstanceNav
          title={instanceTitle}
          parent={instanceParent}
          groups={instanceGroups}
        />
      ) : null}
    </>
  );
}

function InstanceNav({
  title,
  parent,
  groups,
}: {
  title: string;
  parent: { label: string; url: string };
  groups: NavLeafGroup[];
}) {
  return (
    <SidebarGroup className="group-data-[collapsible=icon]:hidden">
      <SidebarGroupLabel>{title}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          <LeafItem
            title={parent.label}
            url={parent.url}
            icon={LayoutDashboard}
            isActive={false}
          />
          {groups.map((group) => (
            <React.Fragment key={group.label ?? "root"}>
              {group.label ? (
                <li className="px-2 pt-2 text-[10px] font-medium uppercase tracking-wider text-sidebar-foreground/70 group-data-[collapsible=icon]:hidden">
                  {group.label}
                </li>
              ) : null}
              {group.items.map((leaf) => (
                <LeafItem
                  key={leaf.url}
                  title={leaf.title}
                  url={leaf.url}
                  icon={leaf.icon}
                  isActive={leaf.isActive}
                />
              ))}
            </React.Fragment>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function AdminNav({
  items,
  isCollapsed,
}: {
  items: NavItem[];
  isCollapsed: boolean;
}) {
  // Accordion: a single shared open section, so expanding one group
  // collapses the others.
  const activeGroupTitle = items.find(
    (item) => item.items?.length && item.isActive,
  )?.title;
  const [openSection, setOpenSection] = React.useState<string | null>(
    activeGroupTitle ?? null,
  );
  React.useEffect(() => {
    if (activeGroupTitle) setOpenSection(activeGroupTitle);
  }, [activeGroupTitle]);

  return (
    <>
      {items.map((item) => {
        if (!item.items?.length) {
          return (
            <SidebarGroup key={item.title}>
              <SidebarGroupContent>
                <SidebarMenu>
                  <LeafItem
                    title={item.title}
                    url={item.url}
                    icon={item.icon}
                    isActive={item.isActive}
                  />
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          );
        }

        if (isCollapsed) {
          return (
            <SidebarGroup key={item.title}>
              <SidebarGroupContent>
                <SidebarMenu>
                  <NestedNavItem item={item} isCollapsed />
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          );
        }

        return (
          <AdminSection
            key={item.title}
            item={item}
            open={openSection === item.title}
            onOpenChange={(next) => setOpenSection(next ? item.title : null)}
          />
        );
      })}
    </>
  );
}

function AdminSection({
  item,
  open,
  onOpenChange,
}: {
  item: NavItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const expanded = open;

  return (
    <Collapsible open={expanded} onOpenChange={onOpenChange}>
      <SidebarGroup>
        <SidebarGroupLabel
          asChild
          className="w-full hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <CollapsibleTrigger>
            <item.icon />
            <span className="min-w-0 flex-1 truncate text-start">{item.title}</span>
            <Chevron open={expanded} />
          </CollapsibleTrigger>
        </SidebarGroupLabel>
        <CollapsibleContent>
          <SidebarGroupContent>
            <SidebarMenu>
              {item.items?.map((child) => (
                <LeafItem
                  key={child.url}
                  title={child.title}
                  url={child.url}
                  icon={child.icon}
                  isActive={child.isActive}
                />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}

function NestedNavItem({
  item,
  isCollapsed,
  flyoutExtra,
  flyoutExtraLabel,
}: {
  item: NavItem;
  isCollapsed: boolean;
  flyoutExtra?: NavLeaf[];
  flyoutExtraLabel?: string;
}) {
  const hasActiveChild = item.items?.some((sub) => sub.isActive) ?? false;
  const [open, setOpen] = React.useState(() => Boolean(item.isActive || hasActiveChild));
  React.useEffect(() => {
    if (item.isActive || hasActiveChild) setOpen(true);
  }, [item.isActive, hasActiveChild]);
  const expanded = open;
  const Icon = item.icon;
  const extraLeaves = flyoutExtra ?? [];

  if (isCollapsed) {
    return (
      <SidebarMenuItem>
        <Popover>
          <PopoverTrigger
            data-active={item.isActive || hasActiveChild ? "" : undefined}
            data-slot="sidebar-menu-button"
            data-sidebar="menu-button"
            data-size="sm"
            className={cn(sidebarMenuButtonVariants({ size: "sm" }), itemClass)}
          >
            <Icon className="size-3.5" />
            <span className="sr-only">{item.title}</span>
          </PopoverTrigger>
          <PopoverContent side="right" align="start" className="w-52 p-2">
            <div className="space-y-0.5">
              <div className="px-2 pb-1 pt-0.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {item.title}
              </div>
              <SidebarMenuButton asChild size="sm" className={itemClass}>
                <Link to={item.url}>
                  <Icon className="size-3.5" />
                  <span>{item.title}</span>
                </Link>
              </SidebarMenuButton>
              {(item.items ?? []).map((sub) => (
                <SidebarMenuButton
                  key={sub.url}
                  asChild
                  size="sm"
                  isActive={sub.isActive}
                  className={itemClass}
                >
                  <Link to={sub.url}>
                    {sub.icon ? <sub.icon className="size-3.5" /> : null}
                    <span>{sub.title}</span>
                  </Link>
                </SidebarMenuButton>
              ))}
              {extraLeaves.length > 0 ? (
                <>
                  <SidebarSeparator className="my-1.5" />
                  <div className="px-2 pb-1 pt-0.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {flyoutExtraLabel || "Instance"}
                  </div>
                  {extraLeaves.map((sub) => (
                    <SidebarMenuButton
                      key={sub.url}
                      asChild
                      size="sm"
                      isActive={sub.isActive}
                      className={itemClass}
                    >
                      <Link to={sub.url}>
                        {sub.icon ? <sub.icon className="size-3.5" /> : null}
                        <span>{sub.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  ))}
                </>
              ) : null}
            </div>
          </PopoverContent>
        </Popover>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        size="sm"
        tooltip={item.title}
        isActive={Boolean(item.isActive) && !hasActiveChild}
        className={itemClass}
      >
        <Link to={item.url}>
          <Icon className="size-3.5" />
          <span className="min-w-0 flex-1 truncate">{item.title}</span>
        </Link>
      </SidebarMenuButton>
      <SidebarMenuAction
        type="button"
        aria-expanded={expanded}
        aria-label={`Toggle ${item.title}`}
        onClick={() => setOpen((value) => !value)}
      >
        <Chevron open={expanded} />
      </SidebarMenuAction>
      {expanded ? (
        <SidebarMenuSub>
          {item.items?.map((sub) => (
            <SidebarMenuSubItem key={sub.url}>
              <SubLeaf sub={sub} />
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      ) : null}
    </SidebarMenuItem>
  );
}

function LeafItem({
  title,
  url,
  icon: Icon,
  isActive,
}: {
  title: string;
  url: string;
  icon?: LucideIcon;
  isActive?: boolean;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        size="sm"
        tooltip={title}
        isActive={isActive}
        className={itemClass}
      >
        <Link to={url}>
          {Icon ? <Icon className="size-3.5" /> : null}
          <span>{title}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function SubLeaf({ sub }: { sub: NavLeaf }) {
  const SubIcon = sub.icon;
  return (
    <SidebarMenuSubButton asChild isActive={sub.isActive} size="sm">
      <Link to={sub.url}>
        {SubIcon ? <SubIcon className="size-3.5" /> : null}
        <span>{sub.title}</span>
      </Link>
    </SidebarMenuSubButton>
  );
}

function buildHostingInstanceGroups(
  serviceId: string,
  activeTab: string,
  hasFirstBackup: boolean,
): NavLeafGroup[] {
  return HOSTING_TAB_GROUPS.map((group) => ({
    label: group.label,
    items: group.tabIds.flatMap((tabId) => {
      if (tabId === "ssh" && !hasFirstBackup) return [];
      const tab = HOSTING_TABS.find((t) => t.id === tabId);
      if (!tab) return [];
      return [
        {
          title: tab.label,
          url: `/hosting/${serviceId}/${tabId}`,
          isActive: (activeTab || "overview") === tabId,
          icon: tab.icon,
        },
      ];
    }),
  })).filter((group) => group.items.length > 0);
}

function buildVpsInstanceGroups(vpsId: string, activeTab: string): NavLeafGroup[] {
  return VPS_TAB_GROUPS.map((group) => ({
    label: group.label,
    items: group.tabIds.flatMap((tabId) => {
      const tab = VPS_TABS.find((t) => t.id === tabId);
      if (!tab) return [];
      return [
        {
          title: tab.label,
          url: `/vps/${vpsId}/${tabId}`,
          isActive: (activeTab || "overview") === tabId,
          icon: tab.icon,
        },
      ];
    }),
  })).filter((group) => group.items.length > 0);
}

function buildPlatformInstanceGroups(
  serverId: string,
  activeTab: string,
): NavLeafGroup[] {
  return PLATFORM_TAB_GROUPS.map((group) => ({
    label: group.label,
    items: group.tabIds.flatMap((tabId) => {
      const tab = PLATFORM_TABS.find((t) => t.id === tabId);
      if (!tab) return [];
      return [
        {
          title: tab.label,
          url: `/app-platform/${serverId}/${tabId}`,
          isActive: (activeTab || "overview") === tabId,
          icon: tab.icon,
        },
      ];
    }),
  })).filter((group) => group.items.length > 0);
}
