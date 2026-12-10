/**
 * Shared public pricing catalog used by the marketing API and support assistant.
 * Keep customer-facing calculations here so chat answers and pricing pages agree.
 *
 * This is the single source of truth for GET /api/pricing/vps,
 * GET /api/pricing/hosting, and GET /api/pricing/platform. Support chat
 * loads the same helpers in-process (not a private admin path) so plan
 * cards and LLM numbers match the public site.
 *
 * Public responses expose sold prices only (base + markup). Wholesale
 * base_price / markup_price stay internal and are never returned from the
 * public catalog helpers.
 */
import { query } from '../lib/database.js';
import { computePlatformBackupPriceMonthly, PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL } from '../lib/platformBillingMath.js';
import { linodeService } from './linodeService.js';
import { LinodeToggleService } from './linodeToggle.js';
import { EnhanceToggleService } from './enhanceToggle.js';
import { PlatformToggleService } from './platformToggle.js';

/** Internal row shape used for sold-price math (never serialized publicly). */
interface VpsPlanCostParts {
  base_price: number;
  markup_price: number;
  backup_price_monthly: number;
  backup_price_hourly: number;
  backup_upcharge_monthly: number;
  backup_upcharge_hourly: number;
}

export interface PublicVpsPlan {
  id: string;
  name: string;
  description: string;
  provider_id?: string | null;
  provider_plan_id?: string | null;
  /** Customer sold monthly price (base + markup). */
  price_monthly: number;
  /** Customer sold hourly price (monthly / 730). */
  price_hourly: number;
  /** Customer sold monthly backup add-on (base + upcharge). */
  backup_price_monthly: number;
  /** Customer sold hourly backup add-on. */
  backup_price_hourly: number;
  daily_backups_enabled: boolean;
  weekly_backups_enabled: boolean;
  region_id?: string | null;
  specifications: Record<string, unknown>;
  type_class: string;
  network_out: number;
}

export interface PublicHostingPlan {
  id: string;
  enhance_plan_id?: string | null;
  name: string;
  description?: string | null;
  features: Record<string, any>;
  service_type: string;
  price_monthly: number;
  trial_days?: number;
  is_reseller_plan?: boolean;
}

export interface PublicPlatformPlan {
  id: string;
  name: string;
  slug: string;
  price_monthly: number;
  backup_price_monthly: number;
  vcpus: number;
  memory_mb: number;
  disk_mb: number;
  transfer_gb: number;
  specifications: Record<string, unknown>;
}

export interface PublicPricingCatalog {
  vps: { enabled: boolean; plans: PublicVpsPlan[] };
  hosting: { enabled: boolean; plans: PublicHostingPlan[] };
  platform: { enabled: boolean; plans: PublicPlatformPlan[] };
}

export interface SupportPricingCard {
  product: 'vps' | 'hosting' | 'platform';
  name: string;
  price: number;
  billing: 'hourly' | 'monthly';
  hourlyPrice?: number;
  summary: string;
  features: string[];
  backup?: string;
  url: '/pricing' | '/web-hosting' | '/platform';
}

function numberValue(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function boolValue(value: unknown): boolean {
  return value === true;
}

function hasResourceKey(features: Record<string, any>, key: string): boolean {
  const resources = features?.resources;
  return Boolean(resources) && Object.prototype.hasOwnProperty.call(resources, key);
}

function isResellerPlanFeatures(features: Record<string, any>): boolean {
  if (!hasResourceKey(features, 'customers')) return false;
  const total = features.resources.customers?.total;
  if (total === undefined || total === null || total === -1) return true;
  const parsed = Number(total);
  return Number.isFinite(parsed) && parsed > 0;
}

function formatCapacityLabel(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 MB';
  const normalizedMb = value >= 1_000_000 ? value / 1_000_000 : value;
  if (normalizedMb >= 1_000_000) {
    return `${(normalizedMb / 1_000_000).toLocaleString('en-US', { maximumFractionDigits: 2 })} TB`;
  }
  if (normalizedMb >= 1_000) {
    return `${(normalizedMb / 1_000).toLocaleString('en-US', { maximumFractionDigits: 2 })} GB`;
  }
  return `${normalizedMb.toLocaleString('en-US', { maximumFractionDigits: 0 })} MB`;
}

function formatPhpVersion(version?: string | null): string | null {
  if (!version) return null;
  const matched = /^php(\d)(\d)$/i.exec(version.trim());
  if (matched) return `PHP ${matched[1]}.${matched[2]}`;
  if (/^php/i.test(version)) return version.replace(/^php/i, 'PHP ');
  return version;
}

function formatQuotaLine(
  features: Record<string, any>,
  key: string,
  unit: string,
  capacity = false,
): string | null {
  if (!hasResourceKey(features, key)) return null;
  const total = features.resources[key]?.total;
  if (total === undefined || total === null || total === -1) return `${unit}: unlimited`;
  if (capacity) return `${unit}: ${formatCapacityLabel(numberValue(total))}`;
  return `${unit}: ${numberValue(total)}`;
}

export function vpsMonthlyPrice(plan: Pick<VpsPlanCostParts, 'base_price' | 'markup_price'>): number {
  return numberValue(plan.base_price) + numberValue(plan.markup_price);
}

export function vpsHourlyPrice(plan: Pick<VpsPlanCostParts, 'base_price' | 'markup_price'>): number {
  return vpsMonthlyPrice(plan) / 730;
}

export function vpsBackupMonthlyPrice(
  plan: Pick<VpsPlanCostParts, 'backup_price_monthly' | 'backup_upcharge_monthly'>,
): number {
  return numberValue(plan.backup_price_monthly) + numberValue(plan.backup_upcharge_monthly);
}

export function vpsBackupHourlyPrice(
  plan: Pick<VpsPlanCostParts, 'backup_price_hourly' | 'backup_upcharge_hourly'>,
): number {
  return numberValue(plan.backup_price_hourly) + numberValue(plan.backup_upcharge_hourly);
}

export async function getPublicVpsPricing(): Promise<{ enabled: boolean; plans: PublicVpsPlan[] }> {
  const enabled = await LinodeToggleService.isEffectivelyEnabled();
  if (!enabled) return { enabled: false, plans: [] };

  const result = await query(
    `SELECT
       id,
       name,
       COALESCE(specifications->>'description', '') AS description,
       provider_id,
       provider_plan_id,
       base_price,
       markup_price,
       backup_price_monthly,
       backup_price_hourly,
       backup_upcharge_monthly,
       backup_upcharge_hourly,
       daily_backups_enabled,
       weekly_backups_enabled,
       COALESCE(specifications->>'region_id', specifications->>'region') AS region_id,
       specifications,
       type_class
     FROM vps_plans
     WHERE active = true
     ORDER BY base_price + markup_price ASC`,
  );

  const networkOutMap: Record<string, number> = {};
  try {
    const linodeTypes = await linodeService.getLinodeTypes();
    for (const type of linodeTypes) {
      networkOutMap[type.id] = numberValue(type.network_out);
    }
  } catch (err) {
    console.warn('Could not fetch Linode types for network_out enrichment:', err);
  }

  const plans = (result.rows || []).map((row: any): PublicVpsPlan => {
    const cost: VpsPlanCostParts = {
      base_price: numberValue(row.base_price),
      markup_price: numberValue(row.markup_price),
      backup_price_monthly: numberValue(row.backup_price_monthly),
      backup_price_hourly: numberValue(row.backup_price_hourly),
      backup_upcharge_monthly: numberValue(row.backup_upcharge_monthly),
      backup_upcharge_hourly: numberValue(row.backup_upcharge_hourly),
    };
    return {
      id: String(row.id),
      name: String(row.name || ''),
      description: String(row.description || ''),
      provider_id: row.provider_id ?? null,
      provider_plan_id: row.provider_plan_id ?? null,
      price_monthly: vpsMonthlyPrice(cost),
      price_hourly: vpsHourlyPrice(cost),
      backup_price_monthly: vpsBackupMonthlyPrice(cost),
      backup_price_hourly: vpsBackupHourlyPrice(cost),
      daily_backups_enabled: boolValue(row.daily_backups_enabled),
      weekly_backups_enabled: row.weekly_backups_enabled !== false,
      region_id: row.region_id ?? null,
      specifications: row.specifications || {},
      type_class: String(row.type_class || 'standard'),
      network_out: networkOutMap[String(row.provider_plan_id || '')] || 0,
    };
  });

  return { enabled: true, plans };
}

export async function getPublicHostingPricing(): Promise<{ enabled: boolean; plans: PublicHostingPlan[] }> {
  const enabled = await EnhanceToggleService.isEffectivelyEnabled();
  if (!enabled) return { enabled: false, plans: [] };

  const result = await query(
    `SELECT id, enhance_plan_id, name, description, features, service_type, price_monthly, trial_days
     FROM hosting_plans
     WHERE is_active = true
     ORDER BY price_monthly ASC, name ASC`,
  );

  return {
    enabled: true,
    plans: (result.rows || []).map((row: any): PublicHostingPlan => {
      const features = row.features || {};
      return {
        id: String(row.id),
        enhance_plan_id: row.enhance_plan_id ?? null,
        name: String(row.name || ''),
        description: row.description ?? null,
        features,
        service_type: String(row.service_type || 'hosting'),
        price_monthly: numberValue(row.price_monthly),
        trial_days: numberValue(row.trial_days),
        is_reseller_plan: isResellerPlanFeatures(features),
      };
    }),
  };
}

function platformSpecNumber(specs: Record<string, unknown>, keys: string[]): number {
  for (const key of keys) {
    const value = numberValue(specs[key]);
    if (value > 0) return value;
  }
  return 0;
}

export async function getPublicPlatformPricing(): Promise<{ enabled: boolean; plans: PublicPlatformPlan[] }> {
  const enabled = await PlatformToggleService.isEffectivelyEnabled();
  if (!enabled) return { enabled: false, plans: [] };

  const result = await query(
    `${PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL}
     WHERE p.is_active = true
     ORDER BY p.display_order ASC, p.price_monthly ASC, p.name ASC`,
  );

  const plans = (result.rows || []).map((row: any): PublicPlatformPlan => {
    const specs =
      row.specifications && typeof row.specifications === 'object' && !Array.isArray(row.specifications)
        ? (row.specifications as Record<string, unknown>)
        : {};
    const memoryMb =
      numberValue(row.min_ram_mb) ||
      platformSpecNumber(specs, ['memory', 'memory_mb']) ||
      platformSpecNumber(specs, ['memory_gb']) * 1024;
    const diskMb =
      platformSpecNumber(specs, ['disk', 'disk_mb', 'storage']) ||
      platformSpecNumber(specs, ['storage_gb', 'disk_gb']) * 1024;

    return {
      id: String(row.id),
      name: String(row.name || ''),
      slug: String(row.slug || ''),
      price_monthly: numberValue(row.price_monthly),
      backup_price_monthly: computePlatformBackupPriceMonthly(row),
      vcpus: platformSpecNumber(specs, ['vcpus', 'vcpus_count', 'cpu']),
      memory_mb: memoryMb,
      disk_mb: diskMb,
      transfer_gb: platformSpecNumber(specs, ['transfer', 'transfer_gb', 'bandwidth_gb']),
      specifications: specs,
    };
  });

  return { enabled: true, plans };
}

export async function getPublicPricingCatalog(): Promise<PublicPricingCatalog> {
  const [vps, hosting, platform] = await Promise.allSettled([
    getPublicVpsPricing(),
    getPublicHostingPricing(),
    getPublicPlatformPricing(),
  ]);

  return {
    vps: vps.status === 'fulfilled' ? vps.value : { enabled: false, plans: [] },
    hosting:
      hosting.status === 'fulfilled'
        ? hosting.value
        : { enabled: false, plans: [] },
    platform:
      platform.status === 'fulfilled'
        ? platform.value
        : { enabled: false, plans: [] },
  };
}

const CATALOG_CACHE_TTL_MS = 60_000;

let catalogCache: { data: PublicPricingCatalog; expiresAt: number } | null = null;
let catalogInFlight: Promise<PublicPricingCatalog> | null = null;

/**
 * TTL-cached catalog for support chat (every turn). Public /api/pricing/*
 * routes keep using uncached getPublicPricingCatalog() so pages stay exact.
 */
export async function getPublicPricingCatalogCached(): Promise<PublicPricingCatalog> {
  const now = Date.now();
  if (catalogCache && catalogCache.expiresAt > now) {
    return catalogCache.data;
  }
  if (catalogInFlight) return catalogInFlight;

  catalogInFlight = getPublicPricingCatalog()
    .then((data) => {
      catalogCache = { data, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
      return data;
    })
    .finally(() => {
      catalogInFlight = null;
    });

  return catalogInFlight;
}

/** Test helper — reset module-level catalog cache. */
export function clearPublicPricingCatalogCache(): void {
  catalogCache = null;
  catalogInFlight = null;
}

/** Fail-closed roster text when the live catalog cannot be loaded. */
export const PLAN_ROSTER_UNAVAILABLE =
  'Live plan roster unavailable. Do not invent or name any plan, price, or product. Link the customer to the pricing pages only.';

/**
 * Exhaustive plan-name + price roster; injected on EVERY support-chat turn.
 * No truncation, no cheap-intent filtering — closed-set grounding for the model.
 */
export function formatPlanRosterForPrompt(catalog: PublicPricingCatalog): string {
  const vpsParts = catalog.vps.enabled
    ? catalog.vps.plans
        .map(vpsCard)
        .sort((a, b) => cardSortPrice(a) - cardSortPrice(b))
        .map((card) => {
          const hourly = numberValue(card.hourlyPrice ?? 0);
          return `${card.name} — $${hourly.toFixed(6)}/hr`;
        })
    : [];

  const hostingParts = catalog.hosting.enabled
    ? catalog.hosting.plans
        .map(hostingCard)
        .sort((a, b) => cardSortPrice(a) - cardSortPrice(b))
        .map((card) => `${card.name} — $${numberValue(card.price).toFixed(2)}/mo`)
    : [];

  const platformParts = catalog.platform.enabled
    ? catalog.platform.plans
        .map(platformCard)
        .sort((a, b) => cardSortPrice(a) - cardSortPrice(b))
        .map((card) => `${card.name} — $${numberValue(card.price).toFixed(2)}/mo`)
    : [];

  if (vpsParts.length === 0 && hostingParts.length === 0 && platformParts.length === 0) {
    return PLAN_ROSTER_UNAVAILABLE;
  }

  const lines: string[] = [];
  if (vpsParts.length > 0) {
    lines.push(`VPS (hourly): ${vpsParts.join('; ')}`);
  }
  if (hostingParts.length > 0) {
    lines.push(`Hosting (monthly): ${hostingParts.join('; ')}`);
  }
  if (platformParts.length > 0) {
    lines.push(`App Platform (monthly prepaid): ${platformParts.join('; ')}`);
  }
  return lines.join('\n');
}

function vpsCard(plan: PublicVpsPlan): SupportPricingCard {
  const specs = plan.specifications || {};
  const memoryGb = numberValue(specs.memory_gb ?? (specs.memory ? numberValue(specs.memory) / 1024 : 0));
  const storageGb = numberValue(specs.storage_gb ?? (specs.disk ? numberValue(specs.disk) / 1024 : 0));
  const transferGb = numberValue(specs.transfer_gb ?? specs.bandwidth_gb ?? specs.transfer);
  const backupsIncluded = plan.daily_backups_enabled || plan.weekly_backups_enabled;
  const backupPrice = numberValue(plan.backup_price_monthly);
  const features = [
    numberValue(specs.vcpus) > 0 ? `${numberValue(specs.vcpus)} vCPU` : null,
    memoryGb > 0 ? `${memoryGb} GB memory` : null,
    storageGb > 0 ? `${storageGb} GB SSD` : null,
    transferGb > 0 ? `${transferGb} GB transfer` : null,
    plan.network_out > 0 ? `${plan.network_out} Mbps network out` : null,
    'Root access',
    'DDoS protection included',
  ].filter((value): value is string => Boolean(value));

  return {
    product: 'vps',
    name: plan.name,
    price: numberValue(plan.price_monthly),
    billing: 'hourly',
    hourlyPrice: numberValue(plan.price_hourly),
    summary: plan.description || `${plan.type_class} VPS plan`,
    features,
    backup: backupsIncluded
      ? 'Backups are included.'
      : backupPrice > 0
        ? `Backups are available as an add-on for $${backupPrice.toFixed(2)}/mo.`
        : 'Backup availability depends on the current catalog.',
    url: '/pricing',
  };
}

function hostingCard(plan: PublicHostingPlan): SupportPricingCard {
  const features = plan.features || {};
  const extraKeys: Array<[string, string, boolean?]> = [
    ['postgresqlDbs', 'PostgreSQL databases'],
    ['domainAliases', 'Domain aliases'],
    ['subdomains', 'Subdomains'],
    ['addonDomains', 'Addon domains'],
    ['forwarders', 'Forwarders'],
    ['stagingWebsites', 'Staging websites'],
    ['dnsRecords', 'DNS records'],
    ['pageViews', 'Page views'],
  ];
  if (plan.is_reseller_plan) {
    extraKeys.push(['customers', 'Customers']);
  }

  const phpDefault = formatPhpVersion(features.defaultPhpVersion);
  const phpAllowed = (features.allowedPhpVersions || [])
    .map((version: string) => formatPhpVersion(version))
    .filter((label: string | null): label is string => Boolean(label));
  const phpExtra = [...new Set(phpAllowed.filter((label) => label !== phpDefault))];
  const phpLine = phpDefault
    ? phpExtra.length > 0
      ? `${phpDefault} (${phpExtra.join(', ')})`
      : phpDefault
    : phpExtra.length > 0
      ? phpExtra.join(', ')
      : null;

  const featureList = [
    formatQuotaLine(features, 'websites', 'Websites'),
    formatQuotaLine(features, 'diskspace', 'Disk space', true),
    formatQuotaLine(features, 'transfer', 'Transfer', true),
    formatQuotaLine(features, 'mailboxes', 'Mailboxes'),
    formatQuotaLine(features, 'mysqlDbs', 'MySQL databases'),
    formatQuotaLine(features, 'ftpUsers', 'FTP users'),
    ...extraKeys.map(([key, unit]) => formatQuotaLine(features, key, unit)),
    phpLine,
    features.redisAllowed ? 'Redis included' : null,
    features.persistentAppsAllowed ? 'Node.js apps allowed' : null,
    Array.isArray(features.allowances) && features.allowances.includes('sshAccess')
      ? 'SSH access'
      : null,
    'cPFence security included',
  ].filter((value): value is string => Boolean(value));

  return {
    product: 'hosting',
    name: plan.name,
    price: numberValue(plan.price_monthly),
    billing: 'monthly',
    summary: plan.description || `${plan.service_type} hosting plan`,
    features: featureList,
    url: '/web-hosting',
  };
}

function platformCard(plan: PublicPlatformPlan): SupportPricingCard {
  const memoryGb = plan.memory_mb > 0 ? Math.round(plan.memory_mb / 1024) : 0;
  const storageGb = plan.disk_mb > 0 ? Math.round(plan.disk_mb / 1024) : 0;
  const backupPrice = numberValue(plan.backup_price_monthly);
  const features = [
    plan.vcpus > 0 ? `${plan.vcpus} vCPU` : null,
    memoryGb > 0 ? `${memoryGb} GB memory` : null,
    storageGb > 0 ? `${storageGb} GB SSD` : null,
    plan.transfer_gb > 0 ? `${plan.transfer_gb} GB transfer` : null,
    'Monthly prepaid',
    'Cancel at period end',
  ].filter((value): value is string => Boolean(value));

  return {
    product: 'platform',
    name: plan.name,
    price: numberValue(plan.price_monthly),
    billing: 'monthly',
    summary: 'Dedicated Docker host — monthly prepaid, cancel at period end',
    features,
    backup:
      backupPrice > 0
        ? `Backups are available as an add-on for $${backupPrice.toFixed(2)}/mo.`
        : 'Backup availability depends on the current catalog.',
    url: '/platform',
  };
}

function cardSortPrice(card: SupportPricingCard): number {
  if (card.billing === 'hourly') {
    return numberValue(card.hourlyPrice ?? card.price);
  }
  return numberValue(card.price);
}

export interface BuildSupportPricingCardsOptions {
  /** Max plans per product line (default 8). */
  maxPerProduct?: number;
  /**
   * When true, keep only the cheapest VPS slice (default 5) so “cheapest”
   * answers stay scannable for the model and the widget cards.
   */
  cheapIntent?: boolean;
  cheapVpsLimit?: number;
}

/** Build a compact, sanitized catalog for the support assistant. */
export function buildSupportPricingCards(
  catalog: PublicPricingCatalog,
  maxPerProductOrOptions: number | BuildSupportPricingCardsOptions = 8,
): SupportPricingCard[] {
  const options: BuildSupportPricingCardsOptions =
    typeof maxPerProductOrOptions === 'number'
      ? { maxPerProduct: maxPerProductOrOptions }
      : maxPerProductOrOptions || {};
  const maxPerProduct = options.maxPerProduct ?? 8;
  const cheapIntent = Boolean(options.cheapIntent);
  const cheapVpsLimit = options.cheapVpsLimit ?? 5;

  const vpsCards = catalog.vps.enabled
    ? catalog.vps.plans
        .map(vpsCard)
        .sort((a, b) => cardSortPrice(a) - cardSortPrice(b))
        .slice(0, cheapIntent ? cheapVpsLimit : maxPerProduct)
    : [];

  // Cheap-intent is almost always about the VPS floor price — skip
  // hosting/platform noise unless VPS is not sold at all.
  const cheapIntentKeepsOthers = cheapIntent && !catalog.vps.enabled;
  const hostingCards =
    (!cheapIntent || cheapIntentKeepsOthers) &&
    catalog.hosting.enabled
      ? catalog.hosting.plans
          .map(hostingCard)
          .sort((a, b) => cardSortPrice(a) - cardSortPrice(b))
          .slice(0, maxPerProduct)
      : [];

  const platformCards =
    (!cheapIntent || cheapIntentKeepsOthers) &&
    catalog.platform.enabled
      ? catalog.platform.plans
          .map(platformCard)
          .sort((a, b) => cardSortPrice(a) - cardSortPrice(b))
          .slice(0, maxPerProduct)
      : [];

  return [...vpsCards, ...hostingCards, ...platformCards];
}

export function formatSupportPricingForPrompt(
  cards: SupportPricingCard[],
  options?: { cheapIntent?: boolean },
): string {
  if (cards.length === 0) return 'No public pricing plans are currently available.';

  const lines: string[] = [];
  if (options?.cheapIntent) {
    const cheapestVps = cards.find((card) => card.product === 'vps');
    if (cheapestVps) {
      const hourly = numberValue(cheapestVps.hourlyPrice ?? 0);
      const monthly = numberValue(cheapestVps.price);
      lines.push(
        `Cheapest VPS in catalog: ${cheapestVps.name} at $${hourly.toFixed(6)}/hr (about $${monthly.toFixed(2)}/mo). Full list below.`,
      );
      lines.push('');
    }
  }

  lines.push(
    cards
      .map((card, index) => {
        const price =
          card.billing === 'hourly'
            ? `$${card.hourlyPrice?.toFixed(6) || '0.000000'}/hr (about $${card.price.toFixed(2)}/mo)`
            : `$${card.price.toFixed(2)}/mo`;
        return [
          `[${index + 1}] ${card.product.toUpperCase()} — ${card.name}`,
          `Price: ${price}`,
          `Summary: ${card.summary}`,
          card.features.length > 0 ? `Features: ${card.features.join(', ')}` : '',
          card.backup ? `Backups: ${card.backup}` : '',
          `Link: ${card.url}`,
        ]
          .filter(Boolean)
          .join('\n');
      })
      .join('\n\n'),
  );

  return lines.join('\n').trim();
}
