import {
  LayoutDashboard,
  Puzzle,
  Rocket,
  Globe,
  ScrollText,
  Settings,
  Terminal,
  Boxes,
  Calendar,
  Shield,
  HardDrive,
  Layers,
  DatabaseBackup,
  type LucideIcon,
} from "lucide-react";

export interface PlatformTabItem {
  id: string;
  label: string;
  icon: LucideIcon;
}

export interface PlatformTabGroup {
  label: string | null;
  tabIds: string[];
}

/**
 * Server-level tabs (`/app-platform/:id/:tab`). SSH is root access to the
 * dedicated Linode itself (recovery / host-level debugging — Docker, Caddy,
 * disk). Per-app Terminal opens a shell inside one running app. The two are
 * complementary, not a replacement for one another.
 */
export const PLATFORM_TABS: PlatformTabItem[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "apps", label: "Applications", icon: Puzzle },
  { id: "deploys", label: "Deployments", icon: Rocket },
  { id: "domains", label: "Domains", icon: Globe },
  { id: "logs", label: "Logs", icon: ScrollText },
  { id: "ssh", label: "SSH", icon: Terminal },
  { id: "firewalls", label: "Firewalls", icon: Shield },
  { id: "volumes", label: "Volumes", icon: HardDrive },
  { id: "images", label: "Images", icon: Layers },
  { id: "backups", label: "Backups", icon: DatabaseBackup },
  { id: "settings", label: "Settings", icon: Settings },
];

export const PLATFORM_TAB_GROUPS: PlatformTabGroup[] = [
  { label: null, tabIds: ["overview"] },
  { label: "Workloads", tabIds: ["apps", "deploys", "domains", "logs"] },
  { label: "Access", tabIds: ["ssh"] },
  { label: "Server", tabIds: ["firewalls", "volumes", "images", "backups", "settings"] },
];

/** Per-app tabs (`/app-platform/:id/apps/:appId/:tab`). */
export const APP_DETAIL_TABS: PlatformTabItem[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "environment", label: "Environment", icon: Boxes },
  { id: "deployments", label: "Deployments", icon: Rocket },
  { id: "domains", label: "Domains", icon: Globe },
  { id: "logs", label: "Logs", icon: ScrollText },
  { id: "terminal", label: "Terminal", icon: Terminal },
  { id: "crons", label: "Scheduled tasks", icon: Calendar },
  { id: "settings", label: "Settings", icon: Settings },
];

export function isPlatformTransitioning(status?: string | null): boolean {
  return ["provisioning", "installing", "deploying", "migrating", "booting", "rebooting"].includes(String(status || ""));
}
