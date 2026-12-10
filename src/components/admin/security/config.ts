import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Eye,
  Fingerprint,
  Gauge,
  KeyRound,
  Lock,
  ShieldAlert,
  UserRound,
} from "lucide-react";

export const SECURITY_TABS = [
  "access",
  "accounts",
  "traffic",
  "ip-activity",
  "fraudlabspro",
  "org-rate-limits",
  "api-keys",
  "devices-ips",
] as const;

export type SecurityTab = (typeof SECURITY_TABS)[number];

export function isSecurityTab(value: string | null): value is SecurityTab {
  return value !== null && (SECURITY_TABS as readonly string[]).includes(value);
}

/** Short / legacy query aliases → canonical SecurityTab ids. */
export const SECURITY_TAB_ALIASES: Record<string, SecurityTab> = {
  "rate-limiting": "org-rate-limits",
  "rate-limits": "org-rate-limits",
  "fraud-protection": "fraudlabspro",
  fraud: "fraudlabspro",
  "ip-rules": "fraudlabspro",
  parity: "access",
  "2fa": "access",
};

export function resolveSecurityTab(value: string | null): SecurityTab {
  if (isSecurityTab(value)) return value;
  if (value && SECURITY_TAB_ALIASES[value]) return SECURITY_TAB_ALIASES[value];
  return "access";
}

export interface SecurityNavItem {
  id: SecurityTab;
  label: string;
  shortLabel?: string;
  description: string;
  icon: LucideIcon;
}

export interface SecurityNavGroup {
  id: string;
  label: string;
  items: SecurityNavItem[];
}

export const SECURITY_NAV_GROUPS: SecurityNavGroup[] = [
  {
    id: "access",
    label: "Access & limits",
    items: [
      {
        id: "access",
        label: "Access",
        description: "Require 2FA, lock admin sessions to known IPs, and schedule panel database backups.",
        icon: Lock,
      },
      {
        id: "accounts",
        label: "Accounts",
        description: "Search customers and grant authenticated rate-limit overrides.",
        icon: UserRound,
      },
      {
        id: "org-rate-limits",
        label: "Org Rate Limits",
        description: "Raise or lower request budgets for whole organizations.",
        icon: Gauge,
      },
      {
        id: "api-keys",
        label: "API Keys",
        description: "Review platform API keys, revoke leaks, and set per-key limits.",
        icon: KeyRound,
      },
    ],
  },
  {
    id: "network",
    label: "Network defense",
    items: [
      {
        id: "devices-ips",
        label: "Devices & IPs",
        shortLabel: "Devices",
        description: "User and IP ledger for multi-account and device tracing.",
        icon: Fingerprint,
      },
    ],
  },
  {
    id: "monitoring",
    label: "Monitoring",
    items: [
      {
        id: "traffic",
        label: "Traffic",
        description: "Top violators and endpoints under rate-limit pressure.",
        icon: Activity,
      },
      {
        id: "ip-activity",
        label: "IP Activity",
        description: "Observed IPs across logins, fraud checks, and rate limits.",
        icon: Eye,
      },
      {
        id: "fraudlabspro",
        label: "FraudLabsPro",
        description: "Registration and payment fraud queue, blocked/trusted IPs, config, and overrides.",
        icon: ShieldAlert,
      },
    ],
  },
];

const NAV_ITEM_BY_ID = new Map<SecurityTab, SecurityNavItem>(
  SECURITY_NAV_GROUPS.flatMap((group) => group.items).map((item) => [item.id, item]),
);

export function getSecurityNavItem(tab: SecurityTab): SecurityNavItem {
  const item = NAV_ITEM_BY_ID.get(tab);
  if (!item) {
    throw new Error(`Unknown security tab: ${tab}`);
  }
  return item;
}
