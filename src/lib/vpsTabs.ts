import {
  Activity,
  BarChart3,
  Database,
  FileText,
  Globe2,
  Server,
  Shield,
  ShieldCheck,
  Terminal as TerminalIcon,
  type LucideIcon,
} from "lucide-react";

/**
 * Shared VPS-instance tab definitions. Consumed by both VPSDetail (renders
 * the in-page tab strip + tab content) and AppSidebar (renders the Cloud
 * rail item's secondary panel) so the two never drift. Mirrors the shape
 * of `hostingTabs.ts` so the sidebar can use the same iteration pattern.
 */
export interface VpsTabItem {
  id: VpsTabId;
  label: string;
  icon: LucideIcon;
  /**
   * True when this tab only applies to Linode-backed instances. The list
   * builder skips these entries when the active instance's provider is
   * not Linode — matching the prior in-page behavior at
   * VPSDetail.tsx:512-535 (where firewall/metrics/storage were gated on
   * `detail?.providerType === "linode" || !detail?.providerType`).
   */
  isLinodeOnly?: boolean;
}

export interface VpsTabGroup {
  label: string | null;
  tabIds: string[];
}

/**
 * Canonical TabId union for VPS detail pages. Copied verbatim from
 * `pages/VPSDetail/types.ts` (which now re-exports this as `TabId`).
 * The `"disks"` member is kept even though no tab renderer references it
 * — the Disks feature renders inside the `storage` tab via
 * `<VPSDisksTab>`, so this id is intentionally unused but the union is
 * preserved exactly.
 */
export type VpsTabId =
  | "overview"
  | "backups"
  | "networking"
  | "activity"
  | "firewall"
  | "metrics"
  | "ssh"
  | "disks"
  | "storage"
  | "notes";

export const VPS_TABS: VpsTabItem[] = [
  { id: "overview", label: "Overview", icon: Server },
  { id: "backups", label: "Backups", icon: ShieldCheck },
  { id: "networking", label: "Networking", icon: Globe2 },
  { id: "activity", label: "Activity", icon: Activity },
  { id: "firewall", label: "Firewalls", icon: Shield, isLinodeOnly: true },
  { id: "metrics", label: "Metrics", icon: BarChart3, isLinodeOnly: true },
  { id: "ssh", label: "SSH", icon: TerminalIcon },
  { id: "storage", label: "Storage", icon: Database, isLinodeOnly: true },
  { id: "notes", label: "Notes", icon: FileText },
];

/**
 * Display order + grouping for the VPS tab list. Customer-visible group
 * labels must stay white-label (never the upstream provider name).
 */
export const VPS_TAB_GROUPS: VpsTabGroup[] = [
  {
    label: null,
    tabIds: [
      "overview",
      "backups",
      "networking",
      "activity",
      "firewall",
      "metrics",
    ],
  },
  { label: "Access", tabIds: ["ssh", "storage", "notes"] },
];

/** Lucide icon per tab id (for sidebar rendering without a tab lookup). */
export function getVpsTabIcon(id: string): LucideIcon | undefined {
  return VPS_TABS.find((t) => t.id === id)?.icon;
}

/**
 * Build the ordered, provider-gated list of VPS tabs for an instance.
 * Matches the prior `tabDefinitions` shape in VPSDetail.tsx:512-535:
 * - When `providerType` is `"linode"` or `undefined`, all tabs are
 *   included (Linode is the only supported provider today; the
 *   `undefined` fallback covers the brief pre-detail-load window).
 * - When `providerType` is any other value, `isLinodeOnly` tabs are
 *   skipped.
 */
export function buildVpsTabsForProvider(
  providerType?: string | null,
): VpsTabItem[] {
  const isLinode = providerType === "linode" || !providerType;
  const out: VpsTabItem[] = [];
  for (const group of VPS_TAB_GROUPS) {
    for (const tabId of group.tabIds) {
      const tab = VPS_TABS.find((t) => t.id === tabId);
      if (!tab) continue;
      if (tab.isLinodeOnly && !isLinode) continue;
      out.push(tab);
    }
  }
  return out;
}
