import type { LucideIcon } from "lucide-react";
import {
  ArrowDownUp,
  Globe2,
  HardDrive,
  Mail,
  Database,
  Users,
  Key,
  Server,
  Cpu,
  MemoryStick,
  Activity,
  Gauge,
  Zap,
  Forward,
  GitBranch,
  Eye,
  Network,
  Code2,
  Box,
  ShieldCheck,
  Terminal,
  AppWindow,
} from "lucide-react";
import type { HostingPlan } from "@/hooks/useHosting";

export interface HostingFeatureSpecRow {
  key: string;
  label: string;
  icon: LucideIcon;
}

export type HostingComparisonGroupId =
  | "resources"
  | "limits"
  | "software"
  | "access"
  | "included";

export type HostingComparisonCell =
  | { type: "text"; value: string }
  | { type: "check"; included: boolean }
  | { type: "absent" };

export interface HostingComparisonRow {
  key: string;
  label: string;
  cells: HostingComparisonCell[];
}

export interface HostingComparisonGroup {
  id: HostingComparisonGroupId;
  label: string;
  rows: HostingComparisonRow[];
}

export interface HostingComparisonModel {
  groups: HostingComparisonGroup[];
  highlightedPlanId: string | null;
}

const countLabels: Record<string, string> = {
  ftpUsers: "FTP users",
  mysqlDbs: "MySQL databases",
  postgresqlDbs: "PostgreSQL databases",
  websites: "Websites",
  mailboxes: "Mailboxes",
  customers: "Customers",
  domainAliases: "Domain aliases",
  subdomains: "Subdomains",
  forwarders: "Forwarders",
  stagingWebsites: "Staging websites",
  addonDomains: "Addon domains",
  pageViews: "Page views",
  dnsRecords: "DNS records",
};

const capacityLabels: Record<string, string> = {
  diskspace: "Disk space",
  transfer: "Transfer",
};

/** Always shown on the comparison matrix, even when a given plan omits the key. */
export const ALWAYS_RESOURCE_KEYS = [
  "websites",
  "diskspace",
  "transfer",
  "mailboxes",
  "mysqlDbs",
  "ftpUsers",
] as const;

const extraResourceOrder: string[] = [
  "postgresqlDbs",
  "domainAliases",
  "subdomains",
  "addonDomains",
  "forwarders",
  "stagingWebsites",
  "dnsRecords",
  "pageViews",
  "customers",
];

const RESOURCE_ICONS: Record<string, LucideIcon> = {
  websites: Globe2,
  ftpUsers: Key,
  mysqlDbs: Database,
  postgresqlDbs: Database,
  mailboxes: Mail,
  customers: Users,
  domainAliases: Globe2,
  subdomains: Server,
  forwarders: Forward,
  stagingWebsites: GitBranch,
  addonDomains: Globe2,
  pageViews: Eye,
  dnsRecords: Network,
  diskspace: HardDrive,
  transfer: ArrowDownUp,
};

const ALLOWANCE_LABELS: Record<string, string> = {
  sshAccess: "SSH access",
  ssh: "SSH access",
  redis: "Redis",
};

const APP_KIND_LABELS: Record<string, string> = {
  wordpress: "WordPress",
  joomla: "Joomla",
  openclaw: "OpenClaw",
};

const APP_KIND_ORDER = ["wordpress", "joomla", "openclaw"] as const;

interface CgroupSpec {
  key: "virtualCpus" | "memoryLimit" | "nproc" | "iops" | "ioBandwidth" | "swapLimit";
  label: string;
  icon: LucideIcon;
  format: (value: number) => string;
}

const cgroupSpecs: CgroupSpec[] = [
  {
    key: "virtualCpus",
    label: "vCPU",
    icon: Cpu,
    format: (v) => `${formatCount(v)} vCPU`,
  },
  {
    key: "memoryLimit",
    label: "Memory",
    icon: MemoryStick,
    format: (v) => `${formatCapacity(v)} Memory`,
  },
  {
    key: "nproc",
    label: "Processes",
    icon: Activity,
    format: (v) => `${formatCount(v)} Processes`,
  },
  {
    key: "iops",
    label: "IOPS",
    icon: Gauge,
    format: (v) => `${formatCount(v)} IOPS`,
  },
  {
    key: "ioBandwidth",
    label: "IO bandwidth",
    icon: Zap,
    format: (v) => `${formatCapacity(v)}/s IO bandwidth`,
  },
  {
    key: "swapLimit",
    label: "Swap",
    icon: MemoryStick,
    format: (v) => `${formatCapacity(v)} Swap`,
  },
];

type ResourceMap = Record<string, { total?: number | null }>;

const hasResourceKey = (resources: ResourceMap, key: string) =>
  Object.prototype.hasOwnProperty.call(resources, key);

const titleizeResourceKey = (key: string) =>
  key
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (char) => char.toUpperCase());

const resourceLabel = (key: string) =>
  capacityLabels[key] ?? countLabels[key] ?? titleizeResourceKey(key);

const resourceIcon = (key: string): LucideIcon => RESOURCE_ICONS[key] ?? Server;

/**
 * Format a count-based resource per the Enhance spec
 * (repo-docs/enhance-oas3-api.yaml, schema `Resource`): a `total` that is not
 * set (null/undefined) means unlimited; `0` means zero quota (none).
 */
export const formatCount = (value: number | null | undefined) => {
  if (value === null || value === undefined || value === -1) {
    return "Unlimited";
  }
  return new Intl.NumberFormat("en-US").format(value);
};

/**
 * Format a capacity resource (disk space / transfer / memory / bandwidth) per
 * the Enhance spec: a `total` that is not set (null/undefined) means unlimited;
 * `0` means zero quota.
 */
export const formatCapacity = (value: number | null | undefined) => {
  if (value === null || value === undefined || value === -1) {
    return "Unlimited";
  }
  if (!Number.isFinite(value) || value <= 0) return "0 MB";

  const normalizedMb = value >= 1_000_000 ? value / 1_000_000 : value;

  if (normalizedMb >= 1_000_000) {
    return `${(normalizedMb / 1_000_000).toLocaleString("en-US", {
      maximumFractionDigits: 2,
    })} TB`;
  }

  if (normalizedMb >= 1_000) {
    return `${(normalizedMb / 1_000).toLocaleString("en-US", {
      maximumFractionDigits: 2,
    })} GB`;
  }

  return `${normalizedMb.toLocaleString("en-US", {
    maximumFractionDigits: 0,
  })} MB`;
};

export function formatPhpVersion(version?: string | null): string | null {
  if (!version) return null;
  const matched = /^php(\d)(\d)$/i.exec(version.trim());
  if (matched) return `PHP ${matched[1]}.${matched[2]}`;
  if (/^php/i.test(version)) return version.replace(/^php/i, "PHP ");
  return version;
}

function formatPhpCell(plan: HostingPlan): HostingComparisonCell {
  const defaultLabel = formatPhpVersion(plan.features?.defaultPhpVersion);
  const allowed = (plan.features?.allowedPhpVersions ?? [])
    .map((version) => formatPhpVersion(version))
    .filter((label): label is string => Boolean(label));
  const uniqueAllowed = [...new Set(allowed.filter((label) => label !== defaultLabel))];

  if (defaultLabel && uniqueAllowed.length > 0) {
    return { type: "text", value: `${defaultLabel} (${uniqueAllowed.join(", ")})` };
  }
  if (defaultLabel) return { type: "text", value: defaultLabel };
  if (uniqueAllowed.length > 0) return { type: "text", value: uniqueAllowed.join(", ") };
  return { type: "absent" };
}

type QuotaKind = "absent" | "unlimited" | "value";

function getResourceQuota(
  resources: ResourceMap,
  key: string,
): { kind: QuotaKind; total: number | null } {
  if (!hasResourceKey(resources, key)) {
    return { kind: "absent", total: null };
  }
  const total = resources[key]?.total;
  if (total === null || total === undefined || total === -1) {
    return { kind: "unlimited", total: null };
  }
  return { kind: "value", total };
}

function formatQuotaText(key: string, quota: { kind: QuotaKind; total: number | null }): string {
  if (quota.kind === "unlimited") return "Unlimited";
  if (quota.kind === "absent") return "—";
  if (key in capacityLabels) return formatCapacity(quota.total);
  return formatCount(quota.total);
}

function quotaCell(key: string, quota: { kind: QuotaKind; total: number | null }): HostingComparisonCell {
  if (quota.kind === "absent") return { type: "absent" };
  return { type: "text", value: formatQuotaText(key, quota) };
}

function planResources(plan: HostingPlan): ResourceMap {
  return plan.features?.resources ?? {};
}

export function isResellerHostingPlan(plan: HostingPlan): boolean {
  if (plan.is_reseller_plan) return true;
  const resources = planResources(plan);
  if (!hasResourceKey(resources, "customers")) return false;
  const total = resources.customers?.total;
  if (total === undefined || total === null || total === -1) return true;
  return Number(total) > 0;
}

function allowanceLabel(name: string): string {
  return ALLOWANCE_LABELS[name] ?? titleizeResourceKey(name);
}

function planAllowances(plan: HostingPlan): string[] {
  const names = plan.features?.allowances ?? [];
  const redisAlreadyShown = Boolean(plan.features?.redisAllowed);
  return names.filter((name) => {
    if (!name) return false;
    if ((name === "redis" || name === "redisAllowed") && redisAlreadyShown) return false;
    return true;
  });
}

function planAllowsApp(plan: HostingPlan, app: string): boolean {
  const allowed = plan.features?.allowedApps;
  if (!Array.isArray(allowed)) return true;
  return allowed.includes(app);
}

function pickHighlightedPlanId(plans: HostingPlan[]): string | null {
  const withTrial = plans.find((plan) => Number(plan.trial_days ?? 0) > 0);
  if (withTrial) return withTrial.id;
  if (plans.length === 0) return null;
  const sorted = [...plans].sort(
    (a, b) => (Number(a.price_monthly) || 0) - (Number(b.price_monthly) || 0),
  );
  const mid = sorted[Math.floor((sorted.length - 1) / 2)];
  return mid?.id ?? null;
}

function anyPlanHasResource(plans: HostingPlan[], key: string): boolean {
  return plans.some((plan) => hasResourceKey(planResources(plan), key));
}

function anyCgroupValue(plans: HostingPlan[], key: CgroupSpec["key"]): boolean {
  return plans.some((plan) => {
    const raw = plan.features?.cgroupLimits?.[key];
    return raw !== null && raw !== undefined;
  });
}

function fsQuotaDuplicatesDisk(plan: HostingPlan): boolean {
  return hasResourceKey(planResources(plan), "diskspace");
}

export function getHostingComparison(plans: HostingPlan[]): HostingComparisonModel {
  const groups: HostingComparisonGroup[] = [];

  const resourceRows: HostingComparisonRow[] = [];
  for (const key of ALWAYS_RESOURCE_KEYS) {
    resourceRows.push({
      key,
      label: resourceLabel(key),
      cells: plans.map((plan) => quotaCell(key, getResourceQuota(planResources(plan), key))),
    });
  }
  for (const key of extraResourceOrder) {
    if (!anyPlanHasResource(plans, key)) continue;
    if (key === "customers" && !plans.some(isResellerHostingPlan)) continue;
    resourceRows.push({
      key,
      label: resourceLabel(key),
      cells: plans.map((plan) => quotaCell(key, getResourceQuota(planResources(plan), key))),
    });
  }
  if (resourceRows.length > 0) {
    groups.push({ id: "resources", label: "Resources", rows: resourceRows });
  }

  const limitRows: HostingComparisonRow[] = [];
  for (const spec of cgroupSpecs) {
    if (!anyCgroupValue(plans, spec.key)) continue;
    limitRows.push({
      key: `cgroup:${spec.key}`,
      label: spec.label,
      cells: plans.map((plan) => {
        const raw = plan.features?.cgroupLimits?.[spec.key];
        if (raw === null || raw === undefined) return { type: "absent" };
        return { type: "text", value: spec.format(raw).replace(new RegExp(`\\s${spec.label}$`), "") };
      }),
    });
  }
  const showFsQuota = plans.some(
    (plan) => plan.features?.fsQuotaLimit?.totalAvailable != null && !fsQuotaDuplicatesDisk(plan),
  );
  if (showFsQuota) {
    limitRows.push({
      key: "fsQuota",
      label: "Filesystem quota",
      cells: plans.map((plan) => {
        const total = plan.features?.fsQuotaLimit?.totalAvailable;
        if (total == null || fsQuotaDuplicatesDisk(plan)) return { type: "absent" };
        return { type: "text", value: formatCapacity(total) };
      }),
    });
  }
  if (limitRows.length > 0) {
    groups.push({ id: "limits", label: "System limits", rows: limitRows });
  }

  const softwareRows: HostingComparisonRow[] = [];
  const anyPhp = plans.some(
    (plan) =>
      Boolean(plan.features?.defaultPhpVersion) ||
      (plan.features?.allowedPhpVersions?.length ?? 0) > 0,
  );
  if (anyPhp) {
    softwareRows.push({
      key: "php",
      label: "PHP",
      cells: plans.map(formatPhpCell),
    });
  }
  if (plans.some((plan) => plan.features?.redisAllowed)) {
    softwareRows.push({
      key: "redis",
      label: "Redis",
      cells: plans.map((plan) => ({
        type: "check",
        included: Boolean(plan.features?.redisAllowed),
      })),
    });
  }
  if (plans.some((plan) => plan.features?.persistentAppsAllowed)) {
    softwareRows.push({
      key: "persistentApps",
      label: "Node.js apps",
      cells: plans.map((plan) => ({
        type: "check",
        included: Boolean(plan.features?.persistentAppsAllowed),
      })),
    });
  }
  const anyAllowedApps = plans.some((plan) => Array.isArray(plan.features?.allowedApps));
  if (anyAllowedApps) {
    for (const app of APP_KIND_ORDER) {
      softwareRows.push({
        key: `app:${app}`,
        label: APP_KIND_LABELS[app],
        cells: plans.map((plan) => ({
          type: "check",
          included: planAllowsApp(plan, app),
        })),
      });
    }
  }
  if (softwareRows.length > 0) {
    groups.push({ id: "software", label: "Software", rows: softwareRows });
  }

  const allowanceNames = [...new Set(plans.flatMap(planAllowances))];
  if (allowanceNames.length > 0) {
    groups.push({
      id: "access",
      label: "Access",
      rows: allowanceNames.map((name) => ({
        key: `allowance:${name}`,
        label: allowanceLabel(name),
        cells: plans.map((plan) => ({
          type: "check" as const,
          included: planAllowances(plan).includes(name),
        })),
      })),
    });
  }

  groups.push({
    id: "included",
    label: "Included",
    rows: [
      {
        key: "cpfence",
        label: "cPFence security",
        cells: plans.map(() => ({ type: "check", included: true })),
      },
    ],
  });

  return {
    groups,
    highlightedPlanId: pickHighlightedPlanId(plans),
  };
}

function specLabelForQuota(key: string, quota: { kind: QuotaKind; total: number | null }): string {
  const label = resourceLabel(key);
  if (quota.kind === "unlimited") return `Unlimited ${label}`;
  if (key in capacityLabels) return `${formatCapacity(quota.total)} ${label}`;
  return `${formatCount(quota.total)} ${label}`;
}

/**
 * Card / hero feature rows from the same model as the comparison matrix.
 * Absent quotas are omitted (cards should not show em dashes). Pass `limit`
 * for compact surfaces such as the marketing hero.
 */
export const getHostingFeatureSpecRows = (
  plan: HostingPlan,
  limit?: number,
): HostingFeatureSpecRow[] => {
  const rows: HostingFeatureSpecRow[] = [];
  const resources = planResources(plan);
  const cgroup = plan.features?.cgroupLimits ?? null;

  for (const key of ALWAYS_RESOURCE_KEYS) {
    const quota = getResourceQuota(resources, key);
    if (quota.kind === "absent") continue;
    rows.push({
      key,
      label: specLabelForQuota(key, quota),
      icon: resourceIcon(key),
    });
  }

  for (const key of extraResourceOrder) {
    if (!hasResourceKey(resources, key)) continue;
    if (key === "customers" && !isResellerHostingPlan(plan)) continue;
    const quota = getResourceQuota(resources, key);
    if (quota.kind === "absent") continue;
    rows.push({
      key,
      label: specLabelForQuota(key, quota),
      icon: resourceIcon(key),
    });
  }

  if (cgroup) {
    for (const spec of cgroupSpecs) {
      const raw = cgroup[spec.key];
      if (raw === null || raw === undefined) continue;
      rows.push({
        key: `cgroup:${spec.key}`,
        label: spec.format(raw),
        icon: spec.icon,
      });
    }
  }

  if (plan.features?.fsQuotaLimit?.totalAvailable != null && !fsQuotaDuplicatesDisk(plan)) {
    rows.push({
      key: "fsQuota",
      label: `${formatCapacity(plan.features.fsQuotaLimit.totalAvailable)} Filesystem quota`,
      icon: HardDrive,
    });
  }

  const phpCell = formatPhpCell(plan);
  if (phpCell.type === "text") {
    rows.push({ key: "php", label: phpCell.value, icon: Code2 });
  }
  if (plan.features?.redisAllowed) {
    rows.push({ key: "redis", label: "Redis", icon: Box });
  }
  if (plan.features?.persistentAppsAllowed) {
    rows.push({ key: "persistentApps", label: "Node.js apps", icon: Server });
  }
  if (Array.isArray(plan.features?.allowedApps)) {
    for (const app of APP_KIND_ORDER) {
      if (!planAllowsApp(plan, app)) continue;
      rows.push({
        key: `app:${app}`,
        label: APP_KIND_LABELS[app],
        icon: AppWindow,
      });
    }
  }

  for (const name of planAllowances(plan)) {
    rows.push({
      key: `allowance:${name}`,
      label: allowanceLabel(name),
      icon: name.toLowerCase().includes("ssh") ? Terminal : ShieldCheck,
    });
  }

  if (typeof limit === "number") {
    return rows.slice(0, limit);
  }
  return rows;
};

export const getHostingFeatureRows = (
  plan: HostingPlan,
  limit = 9,
): string[] => {
  return getHostingFeatureSpecRows(plan, limit).map((row) => row.label);
};

/** Compact string list for support-chat style summaries. */
export function getHostingSupportFeatureList(plan: HostingPlan): string[] {
  return getHostingFeatureSpecRows(plan).map((row) => row.label);
}
