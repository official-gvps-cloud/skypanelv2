import React, { useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  CreditCard,
  Globe,
  HelpCircle,
  LifeBuoy,
  Moon,
  Plus,
  Search,
  Server,
  Sun,
  Container,
  type LucideIcon,
} from "lucide-react";

import { Logo } from "@/components/Logo";
import { CurrencySelect } from "@/components/CurrencySelect";
import NotificationDropdown from "@/components/NotificationDropdown";
import { BRAND_NAME } from "@/lib/brand";
import { generateBreadcrumbs } from "@/lib/breadcrumbs";
import { cn } from "@/lib/utils";
import { useBreadcrumb } from "@/contexts/BreadcrumbContext";
import { useTheme } from "@/hooks/useTheme";
import { useTheme as useBrandTheme } from "@/contexts/ThemeContext";
import { useHostingStatus, useVpsProductStatus } from "@/hooks/useHosting";
import { usePlatformStatus } from "@/hooks/usePlatform";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button, buttonVariants } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";

export interface QuickCreateItem {
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
}

interface AppTopBarProps {
  onOpenCommand: () => void;
}

/**
 * Sticky portal/admin top bar. Composition follows ReUI c-sidebar-1 /
 * c-sidebar-2 inset headers (trigger + breadcrumb + trailing actions) with
 * SkyPanel search, create, notifications, help, currency, and theme.
 */
export function AppTopBar({ onOpenCommand }: AppTopBarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { dynamicOverrides } = useBreadcrumb();
  const { data: hostingStatus } = useHostingStatus();
  const { data: vpsProductStatus } = useVpsProductStatus();
  const { data: platformStatus } = usePlatformStatus();
  const { isDark, toggleTheme } = useTheme();
  const { branding } = useBrandTheme();
  const [helpOpen, setHelpOpen] = useState(false);
  const brandName = branding.siteName?.trim() || BRAND_NAME;

  const breadcrumbs = useMemo(
    () => generateBreadcrumbs(location.pathname, dynamicOverrides),
    [location.pathname, dynamicOverrides],
  );

  const isAdminRoute = location.pathname.startsWith("/admin");

  const quickCreateItems = useMemo<QuickCreateItem[]>(
    () => [
      ...(vpsProductStatus?.enabled
        ? [
            {
              label: "Launch VPS",
              description: "Deploy a new virtual server",
              href: "/vps?create=1",
              icon: Server,
            },
          ]
        : []),
      ...(hostingStatus?.enabled
        ? [
            {
              label: "Create Hosting",
              description: "Order a new Enhance hosting subscription",
              href: "/hosting/store",
              icon: Globe,
            },
          ]
        : []),
      ...(platformStatus?.enabled
        ? [
            {
              label: "New App Server",
              description: "Purchase a dedicated Docker host",
              href: "/app-platform/new",
              icon: Container,
            },
          ]
        : []),
      {
        label: "Create support ticket",
        description: "Open a new support conversation",
        href: "/support",
        icon: LifeBuoy,
      },
      {
        label: "Top up wallet",
        description: "Add funds with secure checkout",
        href: "/billing",
        icon: CreditCard,
      },
    ],
    [hostingStatus?.enabled, vpsProductStatus?.enabled, platformStatus?.enabled],
  );

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-3 backdrop-blur sm:px-4">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <SidebarTrigger className="-ml-1 text-muted-foreground" />
        <Separator
          orientation="vertical"
          className="hidden h-4 shrink-0 md:block"
        />
        <Link to="/dashboard" className="flex min-w-0 items-center gap-2 md:hidden">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-md border border-primary/25 bg-primary/10">
            <Logo size="sm" />
          </div>
          <span className="truncate text-sm font-semibold tracking-tight">
            {brandName}
          </span>
        </Link>
        <Breadcrumb className="hidden min-w-0 md:block">
          <BreadcrumbList className="flex-nowrap whitespace-nowrap">
            {breadcrumbs.map((crumb, index) => (
              <React.Fragment key={`${crumb.label}-${index}`}>
                {index > 0 && <BreadcrumbSeparator className="shrink-0" />}
                <BreadcrumbItem className="min-w-0">
                  {crumb.isActive || !crumb.href ? (
                    <BreadcrumbPage
                      className="block max-w-[16rem] truncate"
                      title={crumb.label}
                    >
                      {crumb.label}
                    </BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink asChild className="block max-w-[16rem] truncate">
                      <Link
                        to={isAdminRoute && index === 0 ? "/admin" : crumb.href}
                        title={crumb.label}
                      >
                        {crumb.label}
                      </Link>
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
              </React.Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="hidden min-w-[12.5rem] justify-start text-muted-foreground shadow-none md:inline-flex"
          onClick={onOpenCommand}
        >
          <Search className="opacity-70" />
          Search…
          <Kbd className="ml-auto">⌘K</Kbd>
        </Button>

        <ButtonGroup>
          <DropdownMenu>
            <DropdownMenuTrigger
              className={cn(
                buttonVariants({ variant: "ghost", size: "icon" }),
                "text-muted-foreground",
              )}
            >
              <Plus />
              <span className="sr-only">Create new service</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64 min-w-64">
              <DropdownMenuLabel>Quick create</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {quickCreateItems.map((item) => {
                const Icon = item.icon;
                return (
                  <DropdownMenuItem
                    key={item.label}
                    className="flex cursor-pointer items-start gap-3 py-2"
                    onSelect={() => navigate(item.href)}
                  >
                    <Icon className="mt-0.5 size-4 text-muted-foreground" />
                    <div className="flex flex-col gap-0.5">
                      <span className="text-sm font-medium leading-tight">
                        {item.label}
                      </span>
                      <span className="text-xs leading-tight text-muted-foreground">
                        {item.description}
                      </span>
                    </div>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>

          <NotificationDropdown />

          <Popover open={helpOpen} onOpenChange={setHelpOpen}>
            <PopoverTrigger
              className={cn(
                buttonVariants({ variant: "ghost", size: "icon" }),
                "text-muted-foreground",
              )}
            >
              <HelpCircle />
              <span className="sr-only">Keyboard shortcuts</span>
            </PopoverTrigger>
            <PopoverContent className="w-80" align="end">
              <div className="space-y-4">
                <div className="space-y-2">
                  <h4 className="font-medium leading-none">Keyboard shortcuts</h4>
                  <p className="text-sm text-muted-foreground">
                    Quick access to common actions
                  </p>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm">Toggle sidebar</span>
                    <Kbd>Ctrl+B</Kbd>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm">Open command palette</span>
                    <Kbd>Ctrl+K</Kbd>
                  </div>
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </ButtonGroup>

        <CurrencySelect className="hidden sm:flex" />

        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={toggleTheme}
          className="text-muted-foreground"
        >
          {isDark ? <Sun /> : <Moon />}
          <span className="sr-only">Toggle theme</span>
        </Button>
      </div>
    </header>
  );
}
