/**
 * Linode API Service for SkyPanelV2
 * Handles integration with Linode API for VPS management
 */

import { config } from '../config/index.js';
import { resolveActiveProviderToken } from '../lib/providerTokens.js';
import { rdnsFqdn } from '../lib/rdnsHostname.js';
import { Client as SSHClient } from 'ssh2';
import { getLishHostVerifier } from './sshHostKeys.js';

export interface LinodeType {
  id: string;
  label: string;
  disk: number;
  memory: number;
  vcpus: number;
  transfer: number;
  price: {
    hourly: number;
    monthly: number;
  };
  addons?: {
    backups?: {
      price?: {
        hourly: number;
        monthly: number;
      };
    };
  };
  network_out: number;
  type_class: string;
  successor?: string;
}

export interface LinodeRegion {
  id: string;
  label: string;
  country: string;
  capabilities: string[];
  status: string;
  site_type?: "core" | "distributed";
  resolvers: {
    ipv4: string;
    ipv6: string;
  };
}

export interface LinodeInstance {
  id: number;
  label: string;
  group: string;
  status: string;
  created: string;
  updated: string;
  type: string;
  ipv4: string[];
  ipv6: string;
  image: string;
  region: string;
  specs: {
    disk: number;
    memory: number;
    vcpus: number;
    gpus: number;
    transfer: number;
  };
  alerts: {
    cpu: number;
    network_in: number;
    network_out: number;
    transfer_quota: number;
    io: number;
  };
  backups: {
    enabled: boolean;
    available: boolean;
    schedule: {
      day: string;
      window: string;
    };
    last_successful: string;
  };
  hypervisor: string;
  watchdog_enabled: boolean;
  tags: string[];
  host_uuid: string;
  has_user_data: boolean;
}

export interface CreateLinodeRequest {
  type: string;
  region: string;
  image: string;
  label: string;
  root_pass: string;
  authorized_keys?: string[];
  backups_enabled?: boolean;
  private_ip?: boolean;
  tags?: string[];
  group?: string;
  stackscript_id?: number;
  stackscript_data?: Record<string, any>;
  /**
   * Reserved public IPv4 to assign at create (max 1).
   * Linode: POST /linode/instances — must be an unassigned reserved address in-region.
   */
  ipv4?: string[];
  /** When set with interfaces, creates using Linode interfaces (not legacy config). */
  interface_generation?: "legacy_config" | "linode";
  interfaces?: Array<Record<string, unknown>>;
  /** Cloud-init / Metadata user data. Linode expects base64 in metadata.user_data. */
  metadata?: { user_data?: string };
}

export interface RebuildLinodeRequest {
  /** Image ID to deploy the Linode Disk from (required). */
  image: string;
  /** Root user password for the newly created disk (required). */
  root_pass: string;
  /** Public SSH keys appended to root's ~/.ssh/authorized_keys. */
  authorized_keys?: string[];
  /** Linode usernames whose profile SSH keys are added automatically. */
  authorized_users?: string[];
  /** Whether to boot the Linode after rebuild. Defaults to true. */
  booted?: boolean;
  /** Disk encryption setting: 'enabled' or 'disabled'. */
  disk_encryption?: 'enabled' | 'disabled';
  /** Maintenance policy: 'linode/migrate' or 'linode/power_off_on'. */
  maintenance_policy?: 'linode/migrate' | 'linode/power_off_on';
  /** User-defined metadata relevant to the rebuild. */
  metadata?: Record<string, any>;
  /** StackScript ID to run during deployment. */
  stackscript_id?: number;
  /** User Defined Fields (UDF) data for the StackScript. */
  stackscript_data?: Record<string, any>;
  /** Linode type ID to resize to during rebuild. */
  type?: string;
}

export interface LinodeImage {
  id: string;
  label: string;
  description: string;
  created: string;
  type: string;
  is_public: boolean;
  vendor: string;
  size: number;
  deprecated: boolean;
  expiry: string | null;
  eol: string | null;
  status: string;
  capabilities: string[];
}

export interface LinodeStackScript {
  id: number;
  username: string;
  label: string;
  description?: string;
  images: string[];
  is_public: boolean;
  created: string;
  updated: string;
  rev_note: string;
  script: string;
  user_defined_fields: Array<{
    name: string;
    label: string;
    default: string;
    example: string;
    oneof: string;
  }>;
  deployments_active: number;
  deployments_total: number;
  mine?: boolean;
}

export interface CreateStackScriptRequest {
  label: string;
  script: string;
  images: string[];
  description?: string;
  is_public?: boolean; // default false
  rev_note?: string;
  user_defined_fields?: Array<{
    name: string;
    label: string;
    default?: string;
    example?: string;
    oneof?: string;
  }>;
}

/** Linode PUT /stackscripts/{id} rejects user_defined_fields; UDFs come from # <UDF> in the script. */
export function stackScriptUpdateBody(
  req: Partial<CreateStackScriptRequest>,
): Omit<Partial<CreateStackScriptRequest>, 'user_defined_fields'> {
  const { user_defined_fields: _ignored, ...rest } = req;
  return rest;
}

export type LinodeMetricTuple = [number, number];

export interface LinodeInstanceStatsSeries {
  cpu?: LinodeMetricTuple[];
  io?: {
    io?: LinodeMetricTuple[];
    swap?: LinodeMetricTuple[];
  };
  netv4?: {
    in?: LinodeMetricTuple[];
    out?: LinodeMetricTuple[];
    private_in?: LinodeMetricTuple[];
    private_out?: LinodeMetricTuple[];
  };
  netv6?: {
    in?: LinodeMetricTuple[];
    out?: LinodeMetricTuple[];
    private_in?: LinodeMetricTuple[];
    private_out?: LinodeMetricTuple[];
  };
}

export interface LinodeInstanceStatsResponse extends LinodeInstanceStatsSeries {
  title?: string;
  data?: LinodeInstanceStatsSeries | null;
}

export type LinodeTransferUsage =
  | number
  | {
    total?: number;
    in?: number;
    out?: number;
    ingress?: number;
    egress?: number;
    inbound?: number;
    outbound?: number;
    bytes?: number;
    amount?: number;
    used?: number;
  };

export interface LinodeInstanceTransferResponse {
  used: LinodeTransferUsage;
  quota: number;
  billable: number;
}

const MARKETPLACE_CATEGORY_PATTERNS: Array<{ regex: RegExp; category: string }> = [
  { regex: /(wordpress|ghost|drupal|joomla|cms)/i, category: 'CMS' },
  { regex: /(mysql|postgres|postgresql|mongodb|redis|mariadb|database)/i, category: 'Databases' },
  { regex: /(docker|kubernetes|jenkins|devops|ansible|terraform)/i, category: 'Developer Tools' },
  { regex: /(grafana|prometheus|monitor|logging|loki|elk|splunk)/i, category: 'Monitoring' },
  { regex: /(vpn|wireguard|openvpn|security|firewall)/i, category: 'Networking' },
  { regex: /(email|mail|smtp|mailserver)/i, category: 'Email' },
  { regex: /(cache|varnish|memcached)/i, category: 'Caching' },
  { regex: /(node|next|react|django|laravel|rails|flask|express|php|python|ruby)/i, category: 'Frameworks' },
  { regex: /(game|minecraft|valheim|terraria)/i, category: 'Gaming' },
];
const DEPRECATED_APP_REGEX = /\[\s*deprecated\s*\]/i;
const SECRET_FIELD_MATCHERS = [/linode api token/i];

function logLinodeService(
  level: 'warn' | 'error',
  message: string,
  details?: Record<string, unknown>,
  error?: unknown,
): void {
  const logger = level === 'warn' ? console.warn : console.error;

  if (details && error !== undefined) {
    logger('[LinodeService]', message, details, error);
    return;
  }

  if (details) {
    logger('[LinodeService]', message, details);
    return;
  }

  if (error !== undefined) {
    logger('[LinodeService]', message, error);
    return;
  }

  logger('[LinodeService]', message);
}

/**
 * Build a provider error with the shape api/lib/errorHandling.ts expects:
 *   { message, status, response: { status, data } }
 *
 * - message: best-effort human reason (no upstream brand prefix)
 * - status: top-level for shouldFallbackToStackScripts / route console logs
 * - response: for handleProviderError status→code mapping and
 *   extractProviderErrorMessage (reads .response.data.errors[])
 *
 * `preParsed` avoids JSON.stringify+reparse when the caller already
 * consumed response.json().
 */
function buildProviderApiError(
  response: Response,
  text: string,
  preParsed?: unknown,
): Error {
  let data: any = preParsed;
  let message = text;

  if (data === undefined) {
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      data = undefined;
    }
  }

  if (data && typeof data === "object") {
    const nestedError =
      typeof data.error === "string"
        ? data.error
        : data.error?.message;
    message =
      data?.errors?.[0]?.reason ||
      data?.message ||
      nestedError ||
      response.statusText ||
      `${response.status} Provider error`;
  }

  const err: any = new Error(
    message || `API error: ${response.status} ${response.statusText}`,
  );
  err.status = response.status;
  err.response = { status: response.status, data: data ?? text };
  return err;
}

export interface AccountTransferResponse {
  used: number;
  quota: number;
  billable: number;
  region_transfers?: Array<{
    id?: string;
    used?: number;
    quota?: number;
    billable?: number;
  }>;
}

export interface LinodeBackupDisk {
  label?: string;
  size?: number;
  filesystem?: string;
}

export interface LinodeVolume {
  id: number;
  label: string;
  status: 'creating' | 'active' | 'resizing' | 'key_rotating';
  size: number;
  region: string;
  linode_id: number | null;
  linode_label: string | null;
  filesystem_path: string;
  created: string;
  updated: string;
  encryption: 'enabled' | 'disabled';
  hardware_type: 'hdd' | 'nvme';
  io_ready: boolean;
  tags: string[];
}

export interface LinodeVolumeType {
  id: string;
  label: string;
  description: string;
  storage_bytes: number;
  price: {
    hourly: number | null;
    monthly: number | null;
    region_prices?: Array<{
      region: string;
      hourly: number | null;
      monthly: number | null;
    }>;
  };
  capabilities: string[];
}

export interface LinodeVolumesResponse {
  data: LinodeVolume[];
  page: number;
  pages: number;
  results: number;
}

export interface LinodeBackupSummary {
  id?: number;
  label?: string | null;
  type?: string;
  status?: string;
  created?: string;
  updated?: string;
  finished?: string | null;
  available?: boolean;
  configs?: string[];
  disks?: LinodeBackupDisk[];
}

export interface LinodeSnapshotCollection {
  current?: LinodeBackupSummary | null;
  in_progress?: LinodeBackupSummary | null;
}

export interface LinodeInstanceBackupsResponse {
  automatic?: LinodeBackupSummary[];
  snapshot?: LinodeSnapshotCollection | null;
}

export interface LinodeIPsResponse {
  ipv4?: Record<string, any[]>;
  ipv6?: Record<string, any>;
}

export interface LinodeFirewallsResponse {
  data?: any[];
}

export interface LinodeInstanceConfigsResponse {
  data?: any[];
}

export interface LinodeEventsResponse {
  data?: any[];
}

export interface LinodeIPAddress {
  address: string;
  gateway: string;
  subnet_mask: string;
  prefix: number;
  type: 'ipv4' | 'ipv6' | 'ipv6/pool' | 'ipv6/range';
  public: boolean;
  rdns: string | null;
  linode_id: number | null;
  region: string;
  interface_id: number | null;
}

export interface LinodeListIPsResponse {
  data: LinodeIPAddress[];
  page: number;
  pages: number;
  results: number;
}

export interface LinodeAllocateIPRequest {
  linode_id: number;
  public: boolean;
  type: 'ipv4' | 'ipv6';
}

export interface LinodeAssignIPsRequest {
  assignments: Array<{ address: string; linode_id: number }>;
  region: string;
}

export interface LinodeShareIPsRequest {
  linode_id: number;
  ips: string[];
}

export interface LinodeIPv6Range {
  range: string;
  prefix: number;
  region: string;
  route_target: string | null;
  is_bgp: boolean;
  linodes: number[];
  created: string;
}

export interface LinodeIPv6Pool {
  range: string;
  prefix: number;
  region: string;
  route_target: string | null;
}

export interface LinodeVLAN {
  label: string;
  region: string;
  linodes: number[];
  created: string;
}

export interface LinodeCreateIPv6RangeRequest {
  linode_id?: number;
  route_target?: string;
  prefix_length: number;
}

/** Generic Linode pagination envelope (`page`/`pages`/`results` + `data`). */
export interface LinodePaginatedResult<T> {
  data: T[];
  page: number;
  pages: number;
  results: number;
}

export interface LinodeInvoiceTaxSummary {
  name: string;
  tax: number;
}

export interface LinodeInvoice {
  id: number;
  label: string;
  date: string;
  total: number;
  subtotal: number;
  tax: number;
  billing_source: 'akamai' | 'linode';
}

export interface LinodeInvoiceDetail extends LinodeInvoice {
  tax_summary?: LinodeInvoiceTaxSummary[];
}

export interface LinodeInvoiceItem {
  label: string;
  type: string;
  amount: number;
  quantity: number | null;
  unit_price: string | null;
  tax: number;
  total: number;
  from: string | null;
  to: string | null;
  region: string | null;
}

export interface LinodePayment {
  id: number;
  date: string;
  usd: number;
}

export interface LinodeMaintenanceEntity {
  id: number;
  label: string;
  type: string;
  url: string;
}

export type LinodeMaintenanceStatus =
  | 'pending'
  | 'scheduled'
  | 'started'
  | 'in-progress'
  | 'completed'
  | 'canceled';

export interface LinodeMaintenance {
  entity: LinodeMaintenanceEntity;
  reason: string;
  status: LinodeMaintenanceStatus;
  type: 'reboot' | 'cold_migration' | 'live_migration' | 'migrate' | 'power_off_on';
  when: string;
  start_time?: string | null;
  complete_time?: string | null;
  not_before?: string | null;
  source?: 'platform' | 'user';
  description?: string;
  maintenance_policy_set?: string;
}

export interface LinodeAccountUserLogin {
  login_datetime: string;
  status: 'successful' | 'failed';
}

export interface LinodeAccountUser {
  username: string;
  email: string;
  restricted: boolean;
  tfa_enabled: boolean;
  ssh_keys: string[];
  last_login: LinodeAccountUserLogin | null;
  password_created: string | null;
  user_type?: string;
}

/** `List a user's grants` response — shape varies per Linode's grants schema, kept loose by design. */
export type LinodeUserGrants = Record<string, unknown>;

export interface LinodeOAuthClient {
  id: string;
  label: string;
  public: boolean;
  redirect_uri: string;
  status: string;
  thumbnail_url: string | null;
  secret?: string;
}

export interface LinodeRegionAvailability {
  region: string;
  plan: string;
  available: boolean;
}

export interface LinodeAccountAvailability {
  region: string;
  available: string[];
  unavailable: string[];
}

const LINODE_TOKEN_UNCONFIGURED_MESSAGE =
  'Linode API token not configured — add an active provider at /admin/compute/providers';

class LinodeService {
  private readonly baseUrl = 'https://api.linode.com/v4';
  private marketplaceAppsEndpointAvailable: boolean | null = null;

  private static isDeprecatedAppName(name?: string): boolean {
    if (!name) return false;
    return DEPRECATED_APP_REGEX.test(name);
  }

  private static shouldAutofillLinodeToken(field: any): boolean {
    const combined = `${field?.name ?? ''} ${field?.label ?? ''}`.toLowerCase();
    if (!combined.trim()) {
      return false;
    }
    return SECRET_FIELD_MATCHERS.some((regex) => regex.test(combined));
  }

  private static partitionUserDefinedFields(fields: any[]): {
    visible: any[];
    secret: Array<{ name: string; type: 'linode_api_token' }>;
  } {
    const visible: any[] = [];
    const secret: Array<{ name: string; type: 'linode_api_token' }> = [];
    if (!Array.isArray(fields)) {
      return { visible, secret };
    }

    for (const field of fields) {
      if (this.shouldAutofillLinodeToken(field)) {
        const name = field?.name || field?.label;
        if (typeof name === 'string' && name.trim().length > 0) {
          secret.push({ name: name.trim(), type: 'linode_api_token' });
        }
        continue;
      }
      visible.push(field);
    }

    return { visible, secret };
  }

  /**
   * Resolves the credential for a call: an explicit per-provider token wins,
   * otherwise the active provider configured at /admin/compute/providers.
   */
  private async resolveDefaultToken(apiToken?: string): Promise<string> {
    if (apiToken?.trim()) {
      return apiToken;
    }
    const credential = await resolveActiveProviderToken('linode');
    if (!credential?.token) {
      throw new Error(LINODE_TOKEN_UNCONFIGURED_MESSAGE);
    }
    return credential.token;
  }

  private async hasDefaultToken(): Promise<boolean> {
    return Boolean((await resolveActiveProviderToken('linode'))?.token);
  }

  /**
   * Test API connection with provided credentials
   */
  async testConnection(apiToken?: string): Promise<{ success: boolean; message: string }> {
    try {
      const token = apiToken || (await resolveActiveProviderToken('linode'))?.token;
      if (!token) {
        return { success: false, message: 'API token not provided — add an active provider at /admin/compute/providers' };
      }

      // Test the connection by fetching account info
      const response = await fetch(`${this.baseUrl}/account`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });

      if (!response.ok) {
        return {
          success: false,
          message: `API authentication failed: ${response.status} ${response.statusText}`
        };
      }

      const data = await response.json();
      return {
        success: true,
        message: `Connected successfully to account: ${data.email || 'Unknown'}`
      };
    } catch (error: any) {
      return {
        success: false,
        message: error.message || 'Connection test failed'
      };
    }
  }

  /**
   * Fetch Linode Marketplace apps. Optionally filter by slug list.
   * Falls back to StackScript discovery when the official apps endpoint
   * is unavailable (e.g., older API deployments returning 404).
   */
  async listMarketplaceApps(slugs?: string[]): Promise<any[]> {
    if (!(await this.hasDefaultToken())) {
      throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
    }

    const slugFilter = this.buildMarketplaceSlugFilter(slugs);
    const shouldUseOfficialEndpoint = this.marketplaceAppsEndpointAvailable !== false;

    if (shouldUseOfficialEndpoint) {
      try {
        const apps = await this.fetchMarketplaceAppsFromOfficialEndpoint(slugFilter);
        this.marketplaceAppsEndpointAvailable = true;
        return apps;
      } catch (error) {
        if (this.shouldFallbackToStackScripts(error)) {
          this.marketplaceAppsEndpointAvailable = false;
          console.warn(
            'Linode Marketplace apps endpoint unavailable (404). Falling back to StackScript discovery.'
          );
        } else {
          console.error('Error fetching Linode Marketplace apps:', error);
          throw error;
        }
      }
    }

    return this.fetchMarketplaceAppsFromStackScripts(slugFilter);
  }

  private shouldFallbackToStackScripts(error: any): boolean {
    if (!error) return false;
    if (typeof error?.status === 'number' && error.status === 404) {
      return true;
    }
    const message = String(error?.message || '').toLowerCase();
    return message.includes('404') || message.includes('not found');
  }

  private buildMarketplaceSlugFilter(slugs?: string[]): Set<string> | null {
    if (!Array.isArray(slugs) || slugs.length === 0) {
      return null;
    }
    const normalized = slugs
      .map((value) => this.normalizeMarketplaceSlug(value))
      .filter((value) => value.length > 0);
    return normalized.length > 0 ? new Set(normalized) : null;
  }

  private filterAppsBySlug(apps: any[], slugFilter?: Set<string> | null): any[] {
    if (!slugFilter || slugFilter.size === 0) {
      return apps;
    }
    return apps.filter((app) => {
      const candidates = new Set<string>();
      const pushCandidate = (value: string | undefined | null) => {
        const normalized = this.normalizeMarketplaceSlug(value);
        if (normalized) {
          candidates.add(normalized);
        }
      };

      pushCandidate(app?.slug);
      pushCandidate(app?.name);
      pushCandidate(app?.display_name);
      pushCandidate(app?.provider_name);

      const primary = this.normalizeMarketplaceSlug(app?.slug || app?.name || app?.display_name);
      if (primary) {
        const trimmed = primary.replace(/-on-.+$/, '');
        if (trimmed && trimmed !== primary) {
          candidates.add(trimmed);
        }
      }

      for (const candidate of candidates) {
        if (slugFilter.has(candidate)) {
          return true;
        }
      }
      return false;
    });
  }

  private async fetchMarketplaceAppsFromOfficialEndpoint(slugFilter?: Set<string> | null): Promise<any[]> {
    const response = await fetch(`${this.baseUrl}/linode/apps`, { headers: await this.getHeaders() });
    if (!response.ok) {
      const txt = await response.text().catch(() => '');
      throw buildProviderApiError(response, txt || `${response.status} ${response.statusText}`);
    }
    const data = await response.json();
    const apps: any[] = Array.isArray(data?.data)
      ? data.data
      : Array.isArray(data)
        ? data
        : [];

    const enriched = await this.attachStackScriptFields(apps);
    const filtered = enriched.filter(
      (app) => !LinodeService.isDeprecatedAppName(app?.display_name || app?.name || '')
    );
    return this.filterAppsBySlug(filtered, slugFilter);
  }

  private async fetchMarketplaceAppsFromStackScripts(slugFilter?: Set<string> | null): Promise<any[]> {
    const scripts = await this.getLinodeStackScripts({
      filter: { username: 'linode', is_public: true },
      pageSize: 500,
    });
    const apps = scripts
      .map((script) => this.mapStackScriptToMarketplaceApp(script))
      .filter((app): app is any => Boolean(app));
    return this.filterAppsBySlug(apps, slugFilter);
  }

  private async attachStackScriptFields(apps: any[]): Promise<any[]> {
    return Promise.all(
      apps.map(async (app) => {
        try {
          if (app.stackscript_id) {
            const stackscript = await this.getStackScript(app.stackscript_id);
            const partitioned = LinodeService.partitionUserDefinedFields(
              stackscript?.user_defined_fields || []
            );
            return {
              ...app,
              user_defined_fields: partitioned.visible,
              secret_fields: partitioned.secret,
            };
          }
        } catch (error) {
          logLinodeService(
            'warn',
            'Failed to fetch StackScript for marketplace app',
            { stackscriptId: app.stackscript_id, appSlug: app.slug },
            error,
          );
        }
        const partitioned = LinodeService.partitionUserDefinedFields(
          Array.isArray(app?.user_defined_fields) ? app.user_defined_fields : []
        );
        return {
          ...app,
          user_defined_fields: partitioned.visible,
          secret_fields: partitioned.secret,
        };
      })
    );
  }

  private mapStackScriptToMarketplaceApp(script: LinodeStackScript): any {
    const slug = this.normalizeMarketplaceSlug(script.label) || `stackscript-${script.id}`;
    if (LinodeService.isDeprecatedAppName(script.label)) {
      return null;
    }
    const partitioned = LinodeService.partitionUserDefinedFields(script.user_defined_fields || []);
    return {
      slug,
      name: script.label,
      display_name: script.label,
      provider_name: script.label,
      category: this.deriveMarketplaceCategory(`${script.label} ${script.description ?? ''}`),
      description: script.description,
      summary: script.rev_note || script.description,
      stackscript_id: script.id,
      user_defined_fields: partitioned.visible,
      secret_fields: partitioned.secret,
      images: script.images,
      deployments_active: script.deployments_active,
      deployments_total: script.deployments_total,
    };
  }

  private normalizeMarketplaceSlug(value: string | undefined | null): string {
    if (!value) {
      return '';
    }
    return value
      .toString()
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  private deriveMarketplaceCategory(text: string): string {
    if (!text) return 'Applications';
    for (const { regex, category } of MARKETPLACE_CATEGORY_PATTERNS) {
      if (regex.test(text)) {
        return category;
      }
    }
    return 'Applications';
  }

  /**
   * Fetch a single Marketplace app by slug.
   */
  async getMarketplaceApp(slug: string): Promise<any | null> {
    const apps = await this.listMarketplaceApps([slug]);
    return apps[0] || null;
  }

  private async getHeaders(apiToken?: string): Promise<HeadersInit> {
    const token = await this.resolveDefaultToken(apiToken);
    return {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }

  /**
   * Get Linode profile for current token (to determine username)
   */
  async getLinodeProfile(): Promise<{ username: string }> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(`${this.baseUrl}/profile`, {
        headers: await this.getHeaders(),
      });
      if (!response.ok) {
        const txt = await response.text().catch(() => '');
        throw buildProviderApiError(response, txt || `${response.status} ${response.statusText}`);
      }
      const data = await response.json();
      return { username: String(data.username || '') };
    } catch (error) {
      console.error('Error fetching Linode profile:', error);
      throw error;
    }
  }

  /**
   * Fetch all available Linode types (plans)
   */
  async getLinodeTypes(): Promise<LinodeType[]> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }
      const isDebug = config.LOG_LEVEL === 'debug' || config.NODE_ENV !== 'production'
      if (isDebug) {
        console.log('Fetching Linode types')
      }
      const response = await fetch(`${this.baseUrl}/linode/types`, {
        headers: await this.getHeaders(),
      });
      if (isDebug) {
        console.log('Linode API response status:', response.status)
      }
      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        if (isDebug) {
          console.error('Linode API error response:', errorText)
        }
        throw buildProviderApiError(
          response,
          errorText || `${response.status} ${response.statusText}`,
        );
      }

      const data = await response.json();
      if (isDebug) {
        console.log('Fetched Linode types:', data.data.length)
      }

      // Map Linode type_class values to standardized categories
      // Use exact values from Linode API to match frontend filtering
      const TYPE_CLASS_MAP: Record<string, string> = {
        'nanode': 'nanode',
        'standard': 'standard',
        'dedicated': 'dedicated',
        'highmem': 'highmem',
        'premium': 'premium',
        'gpu': 'gpu',
        'accelerated': 'accelerated',
      };

      return data.data.map((type: any) => {
        const rawTypeClass = (type.class || type.type_class || '').toLowerCase().trim();
        const mappedTypeClass = TYPE_CLASS_MAP[rawTypeClass] || 'standard';

        // Log warning for unmapped type classes
        if (!TYPE_CLASS_MAP[rawTypeClass] && rawTypeClass) {
          console.warn(`Unmapped Linode type class: "${type.class || type.type_class}" for plan "${type.id}"`);
        }

        return {
          id: type.id,
          label: type.label,
          disk: type.disk,
          memory: type.memory,
          vcpus: type.vcpus,
          transfer: type.transfer,
          price: type.price,
          addons: type.addons, // Include addons for backup pricing
          network_out: type.network_out || 0,
          type_class: mappedTypeClass,
          successor: type.successor,
        };
      });
    } catch (error) {
      console.error('Error fetching Linode types:', error);
      throw error;
    }
  }

  /**
   * Fetch all available Linode images
   */
  async getLinodeImages(apiToken?: string): Promise<LinodeImage[]> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }
      const isDebug = config.LOG_LEVEL === 'debug' || config.NODE_ENV !== 'production'
      if (isDebug) {
        console.log('Fetching Linode images')
      }
      const response = await fetch(`${this.baseUrl}/images`, {
        headers: await this.getHeaders(token),
      });
      if (isDebug) {
        console.log('Linode API response status:', response.status)
      }
      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        if (isDebug) {
          console.error('Linode API error response:', errorText)
        }
        throw buildProviderApiError(
          response,
          errorText || `${response.status} ${response.statusText}`,
        );
      }

      const data = await response.json();
      const allImages = Array.isArray(data?.data) ? data.data : [];
      const filtered = allImages.filter((image: any) => {
        const label = String(image?.label || '');
        const vendor = String(image?.vendor || '');
        const isPublic = Boolean(image?.is_public);

        if (!isPublic) {
          return false;
        }

        if (!vendor.trim()) {
          return false;
        }

        if (/recovery|rescue/i.test(label) || /recovery|rescue/i.test(vendor)) {
          return false;
        }

        return true;
      });

      if (isDebug) {
        console.log('Fetched Linode images:', allImages.length, 'filtered to', filtered.length)
      }

      return filtered.map((image: any) => ({
        id: image.id,
        label: image.label,
        description: image.description,
        created: image.created,
        type: image.type,
        is_public: image.is_public,
        vendor: image.vendor,
        size: image.size,
        deprecated: image.deprecated,
        expiry: image.expiry,
        eol: image.eol,
        status: image.status,
        capabilities: image.capabilities,
      }));
    } catch (error) {
      console.error('Error fetching Linode images:', error);
      throw error;
    }
  }

  /**
   * Fetch Linode StackScripts.
   * When mineOnly is true, use X-Filter to return only scripts owned by the account.
   * Additional filters can be provided via the options parameter.
   */
  async getLinodeStackScripts(options: { mineOnly?: boolean; filter?: Record<string, any>; pageSize?: number } = {}): Promise<LinodeStackScript[]> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }
      const isDebug = config.LOG_LEVEL === 'debug' || config.NODE_ENV !== 'production';
      if (isDebug) {
        console.log('Fetching Linode stack scripts');
      }

      const headers: Record<string, string> = {
        ...(await this.getHeaders() as Record<string, string>),
      };

      const filter: Record<string, any> = { ...(options.filter || {}) };
      if (options.mineOnly) {
        filter.mine = true;
      }
      if (Object.keys(filter).length > 0) {
        headers['X-Filter'] = JSON.stringify(filter);
      }

      const pageSize = options.pageSize ?? 500;
      let page = 1;
      const scripts: LinodeStackScript[] = [];

      while (true) {
        const response = await fetch(`${this.baseUrl}/linode/stackscripts?page=${page}&page_size=${pageSize}`, {
          headers,
        });
        if (isDebug) {
          console.log('Linode API response status:', response.status, 'for StackScripts page', page);
        }
        if (!response.ok) {
          const errorText = await response.text().catch(() => '');
          if (isDebug) {
            console.error('Linode API error response:', errorText);
          }
          throw buildProviderApiError(
            response,
            errorText || `${response.status} ${response.statusText}`,
          );
        }

        const data = await response.json();
        const rows: any[] = Array.isArray(data?.data) ? data.data : [];
        if (isDebug) {
          console.log(`Fetched ${rows.length} StackScripts on page ${data?.page ?? page} of ${data?.pages ?? '?'}`);
        }

        scripts.push(
          ...rows.map((stackscript: any) => ({
            id: stackscript.id,
            username: stackscript.username,
            label: stackscript.label,
            description: stackscript.description,
            images: stackscript.images,
            is_public: stackscript.is_public,
            created: stackscript.created,
            updated: stackscript.updated,
            rev_note: stackscript.rev_note,
            script: stackscript.script,
            user_defined_fields: stackscript.user_defined_fields || [],
            deployments_active: stackscript.deployments_active,
            deployments_total: stackscript.deployments_total,
            mine: stackscript.mine === true,
          }))
        );

        const currentPage = Number(data?.page ?? page);
        const totalPages = Number(data?.pages ?? currentPage);
        if (!rows.length || currentPage >= totalPages) {
          break;
        }
        page += 1;
      }

      return scripts;
    } catch (error) {
      console.error('Error fetching Linode stack scripts:', error);
      throw error;
    }
  }

  /**
   * Create a new StackScript
   */
  async createStackScript(req: CreateStackScriptRequest): Promise<LinodeStackScript> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const body: any = {
        label: req.label,
        script: req.script,
        images: req.images,
        is_public: req.is_public ?? false,
        rev_note: req.rev_note ?? `Initial version created via ${config.COMPANY_BRAND_NAME}`,
        description: req.description ?? req.label,
      };
      const response = await fetch(`${this.baseUrl}/linode/stackscripts`, {
        method: 'POST',
        headers: await this.getHeaders(),
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const txt = await response.text().catch(() => '');
        throw buildProviderApiError(response, txt || `${response.status} ${response.statusText}`);
      }
      const data = await response.json();
      return data as LinodeStackScript;
    } catch (error) {
      console.error('Error creating Linode StackScript:', error);
      throw error;
    }
  }

  /**
   * Update an existing StackScript by id
   */
  async updateStackScript(id: number, req: Partial<CreateStackScriptRequest>): Promise<LinodeStackScript> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const body = stackScriptUpdateBody(req);
      const response = await fetch(`${this.baseUrl}/linode/stackscripts/${id}`, {
        method: 'PUT',
        headers: await this.getHeaders(),
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const txt = await response.text().catch(() => '');
        throw buildProviderApiError(response, txt || `${response.status} ${response.statusText}`);
      }
      const data = await response.json();
      return data as LinodeStackScript;
    } catch (error) {
      console.error('Error updating Linode StackScript:', error);
      throw error;
    }
  }

  /**
   * Find a StackScript by label (exact match)
   */
  async findStackScriptByLabel(label: string): Promise<LinodeStackScript | null> {
    const scripts = await this.getLinodeStackScripts({ mineOnly: true });
    const needle = String(label).trim().toLowerCase();
    const match = scripts.find((s) => s.mine === true && String(s.label).trim().toLowerCase() === needle);
    return match || null;
  }

  /**
   * Fetch a single StackScript by ID
   */
  async getStackScript(stackscriptId: number): Promise<LinodeStackScript | null> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }
      const response = await fetch(`${this.baseUrl}/linode/stackscripts/${stackscriptId}`, {
        headers: await this.getHeaders(),
      });
      if (!response.ok) {
        if (response.status === 404) {
          return null;
        }
        const txt = await response.text().catch(() => '');
        throw buildProviderApiError(response, txt || `${response.status} ${response.statusText}`);
      }

      const stackscript = await response.json();
      return {
        id: stackscript.id,
        username: stackscript.username,
        label: stackscript.label,
        description: stackscript.description,
        images: stackscript.images,
        is_public: stackscript.is_public,
        created: stackscript.created,
        updated: stackscript.updated,
        rev_note: stackscript.rev_note,
        script: stackscript.script,
        user_defined_fields: stackscript.user_defined_fields || [],
        deployments_active: stackscript.deployments_active,
        deployments_total: stackscript.deployments_total,
        mine: stackscript.mine === true,
      };
    } catch (error) {
      logLinodeService('error', 'Error fetching StackScript', { stackscriptId }, error);
      throw error;
    }
  }

  /**
   * Fetch all available Linode regions
   */
  async getLinodeRegions(apiToken?: string): Promise<LinodeRegion[]> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }
      const isDebug = config.LOG_LEVEL === 'debug' || config.NODE_ENV !== 'production'
      if (isDebug) {
        console.log('Fetching Linode regions')
      }
      const response = await fetch(`${this.baseUrl}/regions`, {
        headers: await this.getHeaders(token),
      });
      if (isDebug) {
        console.log('Linode API response status:', response.status)
      }
      if (!response.ok) {
        if (isDebug) {
          const errorText = await response.text()
          console.error('Linode API error response:', errorText)
        }
        throw buildProviderApiError(response, `${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      if (isDebug) {
        console.log('Fetched Linode regions:', data.data.length)
      }
      return data.data.map((region: any) => ({
        id: region.id,
        label: region.label,
        country: region.country,
        capabilities: Array.isArray(region.capabilities) ? region.capabilities : [],
        status: region.status,
        site_type: region.site_type === "distributed" ? "distributed" : "core",
        resolvers: region.resolvers,
      }));
    } catch (error) {
      console.error('Error fetching Linode regions:', error);
      throw error;
    }
  }

  /**
   * Fetch all Linode instances for the account
   */
  async getLinodeInstances(): Promise<LinodeInstance[]> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances`, {
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        throw buildProviderApiError(response, `${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      return data.data;
    } catch (error) {
      console.error('Error fetching Linode instances:', error);
      throw error;
    }
  }

  /**
   * Create a new Linode instance
   */
  async createLinodeInstance(
    createRequest: CreateLinodeRequest,
    apiToken?: string,
  ): Promise<LinodeInstance> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances`, {
        method: 'POST',
        headers: await this.getHeaders(token),
        body: JSON.stringify(createRequest),
        signal: AbortSignal.timeout(120_000),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => undefined);
        throw buildProviderApiError(
          response,
          errorData !== undefined ? JSON.stringify(errorData) : `${response.status} ${response.statusText}`,
          errorData,
        );
      }

      const data = await response.json();
      return data;
    } catch (error) {
      console.error('Error creating Linode instance:', error);
      throw error;
    }
  }

  /**
   * Get a specific Linode instance
   */
  async getLinodeInstance(instanceId: number, apiToken?: string): Promise<LinodeInstance> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}`, {
        headers: await this.getHeaders(token),
      });

      if (!response.ok) {
        throw buildProviderApiError(response, `${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      return data;
    } catch (error) {
      if ((error as { status?: number })?.status !== 404) {
        console.error('Error fetching Linode instance:', error);
      }
      throw error;
    }
  }

  /**
   * Update a Linode instance (e.g., label/hostname)
   */
  async updateLinodeInstance(instanceId: number, updateData: { label?: string;[key: string]: any }): Promise<LinodeInstance> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}`, {
        method: 'PUT',
        headers: await this.getHeaders(),
        body: JSON.stringify(updateData),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => undefined);
        throw buildProviderApiError(
          response,
          errorData !== undefined ? JSON.stringify(errorData) : `${response.status} ${response.statusText}`,
          errorData,
        );
      }

      const data = await response.json();
      return data;
    } catch (error) {
      console.error('Error updating Linode instance:', error);
      throw error;
    }
  }

  /**
   * Fetch runtime statistics for a specific instance (last 24 hours)
   */
  async getLinodeInstanceStats(instanceId: number): Promise<LinodeInstanceStatsResponse> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/stats`, {
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      return data as LinodeInstanceStatsResponse;
    } catch (error) {
      console.error('Error fetching Linode instance stats:', error);
      throw error;
    }
  }

  /**
   * Fetch current-month transfer usage for an instance
   */
  async getLinodeInstanceTransfer(instanceId: number): Promise<LinodeInstanceTransferResponse> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/transfer`, {
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      return data as LinodeInstanceTransferResponse;
    } catch (error) {
      console.error('Error fetching Linode transfer usage:', error);
      throw error;
    }
  }

  async getAccountTransfer(): Promise<AccountTransferResponse> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/account/transfer`, {
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      return data as AccountTransferResponse;
    } catch (error) {
      console.error('Error fetching Linode account transfer usage:', error);
      throw error;
    }
  }

  /**
   * Fetch available backups for an instance
   */
  async getLinodeInstanceBackups(instanceId: number): Promise<LinodeInstanceBackupsResponse> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/backups`, {
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      return data as LinodeInstanceBackupsResponse;
    } catch (error) {
      console.error('Error fetching Linode backups:', error);
      throw error;
    }
  }

  async enableLinodeBackups(instanceId: number): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('API token not configured');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/backups/enable`, {
        method: 'POST',
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');

        // Preserve the 24h reactivation special-case as a controlled message
        // with status attached so handleProviderError maps correctly.
        try {
          const errorData = text ? JSON.parse(text) : undefined;
          if (errorData?.errors && Array.isArray(errorData.errors)) {
            const errorReasons = errorData.errors.map((err: any) => err.reason || '').join(' ');
            if (errorReasons.includes('Please wait 24 hours before reactivating backups')) {
              const err: any = new Error(
                'Please wait 24 hours before reactivating backups for this VPS instance',
              );
              err.status = response.status;
              err.response = { status: response.status, data: errorData };
              throw err;
            }
          }
        } catch (special) {
          if (special instanceof Error && special.message.includes('24 hours')) {
            throw special;
          }
        }

        throw buildProviderApiError(
          response,
          text || `${response.status} ${response.statusText}`,
        );
      }
    } catch (error) {
      console.error('Error enabling backups:', error);
      throw error;
    }
  }

  async cancelLinodeBackups(instanceId: number): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('API token not configured');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/backups/cancel`, {
        method: 'POST',
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(
          response,
          text || `${response.status} ${response.statusText}`,
        );
      }
    } catch (error) {
      console.error('Error disabling backups:', error);
      throw error;
    }
  }

  async updateLinodeBackupSchedule(
    instanceId: number,
    schedule: { day?: string | null; window?: string | null }
  ): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const scheduleFields: Record<string, unknown> = {};

      if (schedule.day !== undefined) {
        scheduleFields.day = schedule.day ?? null;
      }
      if (schedule.window !== undefined) {
        scheduleFields.window = schedule.window ?? null;
      }

      if (Object.keys(scheduleFields).length === 0) {
        return;
      }

      const payload = { backups: { schedule: scheduleFields } };

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}`, {
        method: 'PUT',
        headers: await this.getHeaders(),
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      console.error('Error updating Linode backup schedule:', error);
      throw error;
    }
  }

  async createLinodeBackup(instanceId: number, label?: string): Promise<Record<string, unknown>> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/backups`, {
        method: 'POST',
        headers: await this.getHeaders(),
        body: JSON.stringify(label ? { label } : {}),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        // Brand-free message + response shape for handleProviderError.
        throw buildProviderApiError(
          response,
          text || `${response.status} ${response.statusText}`,
        );
      }

      const data = await response.json().catch(() => ({}));
      return data as Record<string, unknown>;
    } catch (error) {
      console.error('Error creating Linode backup snapshot:', error);
      throw error;
    }
  }

  async restoreLinodeBackup(
    instanceId: number,
    backupId: number,
    options: { overwrite?: boolean; targetInstanceId?: number } = {}
  ): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const targetInstanceId = options.targetInstanceId ?? instanceId;
      const payload: Record<string, unknown> = {
        linode_id: targetInstanceId,
      };

      if (options.overwrite !== undefined) {
        payload.overwrite = Boolean(options.overwrite);
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/backups/${backupId}/restore`, {
        method: 'POST',
        headers: await this.getHeaders(),
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      console.error('Error restoring Linode backup:', error);
      throw error;
    }
  }

  async getLinodeInstanceIPs(instanceId: number): Promise<LinodeIPsResponse> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/ips`, {
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      return data as LinodeIPsResponse;
    } catch (error) {
      console.error('Error fetching Linode IP assignments:', error);
      throw error;
    }
  }

  async getLinodeInstanceFirewalls(instanceId: number): Promise<LinodeFirewallsResponse> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/firewalls`, {
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      return data as LinodeFirewallsResponse;
    } catch (error) {
      console.error('Error fetching Linode firewalls:', error);
      throw error;
    }
  }

  async listFirewalls(): Promise<Record<string, unknown>[]> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const pageSize = 100;
      let page = 1;
      let totalPages = 1;
      const results: Record<string, unknown>[] = [];

      while (page <= totalPages) {
        const response = await fetch(`${this.baseUrl}/networking/firewalls?page=${page}&page_size=${pageSize}`, {
          headers: await this.getHeaders(),
        });

        if (!response.ok) {
          const text = await response.text().catch(() => '');
          throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
        }

        const payload = await response.json();
        const data = Array.isArray(payload?.data) ? payload.data : [];
        results.push(...(data as Record<string, unknown>[]));
        const pages = Number(payload?.pages ?? 1);
        totalPages = Number.isFinite(pages) && pages > 0 ? pages : 1;
        page += 1;
      }

      return results;
    } catch (error) {
      console.error('Error listing firewalls:', error);
      throw error;
    }
  }

  async getLinodeInstanceConfigs(instanceId: number): Promise<LinodeInstanceConfigsResponse> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/configs`, {
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      return data as LinodeInstanceConfigsResponse;
    } catch (error) {
      console.error('Error fetching Linode configuration profiles:', error);
      throw error;
    }
  }

  async getFirewallDevices(firewallId: number): Promise<Record<string, unknown>[]> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/firewalls/${firewallId}/devices`, {
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      const payload = await response.json();
      const devices = Array.isArray(payload?.data) ? payload.data : [];
      return devices as Record<string, unknown>[];
    } catch (error) {
      logLinodeService('error', 'Error fetching firewall devices', { firewallId }, error);
      throw error;
    }
  }

  async attachFirewallToLinode(firewallId: number, instanceId: number): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/firewalls/${firewallId}/devices`, {
        method: 'POST',
        headers: await this.getHeaders(),
        body: JSON.stringify({ type: 'linode', id: instanceId }),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      logLinodeService(
        'error',
        'Error attaching firewall to Linode',
        { firewallId, instanceId },
        error,
      );
      throw error;
    }
  }

  async detachFirewallFromLinode(firewallId: number, deviceId: number): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/firewalls/${firewallId}/devices/${deviceId}`, {
        method: 'DELETE',
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      logLinodeService(
        'error',
        'Error detaching firewall device',
        { firewallId, deviceId },
        error,
      );
      throw error;
    }
  }

  async createFirewall(label: string, rules: {
    inbound_policy: 'ACCEPT' | 'DROP';
    outbound_policy: 'ACCEPT' | 'DROP';
    inbound?: Array<{ protocol: string; ports?: string; addresses: { ipv4?: string[]; ipv6?: string[] }; action: 'ACCEPT' | 'DROP'; label?: string; description?: string }>;
    outbound?: Array<{ protocol: string; ports?: string; addresses: { ipv4?: string[]; ipv6?: string[] }; action: 'ACCEPT' | 'DROP'; label?: string; description?: string }>;
  }, tags?: string[], devices?: { linodes?: number[] }): Promise<Record<string, unknown>> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const body: Record<string, unknown> = { label, rules };
      if (tags) body.tags = tags;
      if (devices?.linodes?.length) {
        body.devices = { linodes: devices.linodes };
      }

      const response = await fetch(`${this.baseUrl}/networking/firewalls`, {
        method: 'POST',
        headers: await this.getHeaders(),
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error creating firewall:', error);
      throw error;
    }
  }

  async getFirewall(firewallId: number): Promise<Record<string, unknown>> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/firewalls/${firewallId}`, {
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      logLinodeService('error', 'Error fetching firewall', { firewallId }, error);
      throw error;
    }
  }

  async updateFirewall(firewallId: number, updates: { label?: string; status?: 'enabled' | 'disabled'; tags?: string[] }): Promise<Record<string, unknown>> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/firewalls/${firewallId}`, {
        method: 'PUT',
        headers: await this.getHeaders(),
        body: JSON.stringify(updates),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      logLinodeService('error', 'Error updating firewall', { firewallId }, error);
      throw error;
    }
  }

  async deleteFirewall(firewallId: number): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/firewalls/${firewallId}`, {
        method: 'DELETE',
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      logLinodeService('error', 'Error deleting firewall', { firewallId }, error);
      throw error;
    }
  }

  async getFirewallRules(firewallId: number): Promise<Record<string, unknown>> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/firewalls/${firewallId}/rules`, {
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      logLinodeService('error', 'Error fetching firewall rules', { firewallId }, error);
      throw error;
    }
  }

  async updateFirewallRules(firewallId: number, rules: {
    inbound_policy: 'ACCEPT' | 'DROP';
    outbound_policy: 'ACCEPT' | 'DROP';
    inbound?: Array<{ protocol: string; ports?: string; addresses: { ipv4?: string[]; ipv6?: string[] }; action: 'ACCEPT' | 'DROP'; label?: string; description?: string }>;
    outbound?: Array<{ protocol: string; ports?: string; addresses: { ipv4?: string[]; ipv6?: string[] }; action: 'ACCEPT' | 'DROP'; label?: string; description?: string }>;
  }): Promise<Record<string, unknown>> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/firewalls/${firewallId}/rules`, {
        method: 'PUT',
        headers: await this.getHeaders(),
        body: JSON.stringify(rules),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      logLinodeService('error', 'Error updating firewall rules', { firewallId }, error);
      throw error;
    }
  }

  async getFirewallHistory(firewallId: number): Promise<Record<string, unknown>[]> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/firewalls/${firewallId}/history`, {
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      return Array.isArray(data?.data) ? data.data : [];
    } catch (error) {
      logLinodeService('error', 'Error fetching firewall history', { firewallId }, error);
      throw error;
    }
  }

  async getFirewallSettings(): Promise<Record<string, unknown>> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/firewalls/settings`, {
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error fetching firewall settings:', error);
      throw error;
    }
  }

  async updateFirewallSettings(settings: Record<string, unknown>): Promise<Record<string, unknown>> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/firewalls/settings`, {
        method: 'PUT',
        headers: await this.getHeaders(),
        body: JSON.stringify(settings),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error updating firewall settings:', error);
      throw error;
    }
  }

  async listFirewallTemplates(): Promise<Record<string, unknown>[]> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/firewalls/templates`, {
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      return Array.isArray(data?.data) ? data.data : [];
    } catch (error) {
      console.error('Error listing firewall templates:', error);
      throw error;
    }
  }

  async getFirewallTemplate(slug: string): Promise<Record<string, unknown>> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/firewalls/templates/${encodeURIComponent(slug)}`, {
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      logLinodeService('error', 'Error fetching firewall template', { slug }, error);
      throw error;
    }
  }

  async getLinodeInstanceEvents(instanceId: number, params: { page?: number; pageSize?: number } = {}): Promise<LinodeEventsResponse> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const page = params.page && params.page > 0 ? params.page : 1;
      const pageSize = params.pageSize && params.pageSize >= 25 ? Math.min(params.pageSize, 100) : 25;

      const search = new URLSearchParams();
      search.set('page', String(page));
      search.set('page_size', String(pageSize));

      const filter = {
        '+order': 'desc',
        '+order_by': 'created',
        'entity.type': 'linode',
        'entity.id': instanceId,
      };

      const headers = {
        ...await this.getHeaders(),
        'X-Filter': JSON.stringify(filter),
      };

      const response = await fetch(`${this.baseUrl}/account/events?${search.toString()}`, {
        headers,
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      return data as LinodeEventsResponse;
    } catch (error) {
      console.error('Error fetching Linode events:', error);
      throw error;
    }
  }

  async getAccountNetworkingIPs(): Promise<{ data: Array<{ address: string; rdns: string | null; type: string }> }> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }
      const response = await fetch(`${this.baseUrl}/networking/ips?page_size=500`, {
        headers: await this.getHeaders(),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      const data = await response.json();
      return data as { data: Array<{ address: string; rdns: string | null; type: string }> };
    } catch (error) {
      console.error('Error fetching account networking IPs:', error);
      throw error;
    }
  }

  async updateIPAddressReverseDNS(address: string, rdns: string | null): Promise<Record<string, unknown>> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/ips/${encodeURIComponent(address)}`, {
        method: 'PUT',
        headers: await this.getHeaders(),
        body: JSON.stringify({ rdns }),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        // Try to parse Linode's error structure for a clearer message
        try {
          const data = JSON.parse(text);
          if (data?.errors && Array.isArray(data.errors) && data.errors.length > 0) {
            const reason = data.errors.map((e: any) => e?.reason || '').join(' ').trim();
            const sanitized = reason.replace(/\bLinode\b/gi, 'VPS provider');
            if (sanitized) {
              throw new Error(sanitized);
            }
          }
        } catch {
          // fall through to generic error below
        }
        throw buildProviderApiError(response, `${response.status} ${response.statusText}`);
      }

      const payload = await response.json().catch(() => ({}));
      return payload as Record<string, unknown>;
    } catch (error) {
      logLinodeService('error', 'Error updating rDNS', { address }, error);
      throw error;
    }
  }

  /**
   * Boot a Linode instance
   */
  async bootLinodeInstance(instanceId: number, apiToken?: string): Promise<void> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/boot`, {
        method: 'POST',
        headers: await this.getHeaders(token),
      });

      if (!response.ok) {
        throw buildProviderApiError(response, `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      console.error('Error booting Linode instance:', error);
      throw error;
    }
  }

  /**
   * Shutdown a Linode instance
   */
  async shutdownLinodeInstance(instanceId: number, apiToken?: string): Promise<void> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/shutdown`, {
        method: 'POST',
        headers: await this.getHeaders(token),
      });

      if (!response.ok) {
        throw buildProviderApiError(response, `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      console.error('Error shutting down Linode instance:', error);
      throw error;
    }
  }

  /**
   * Reboot a Linode instance
   */
  async rebootLinodeInstance(instanceId: number): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/reboot`, {
        method: 'POST',
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        throw buildProviderApiError(response, `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      console.error('Error rebooting Linode instance:', error);
      throw error;
    }
  }

  /**
   * Resolve the Lish SSH gateway host for a Linode region. LISH-via-SSH requires
   * the regional gateway (e.g. `lish-us-east.linode.com`); the Linode REST API
   * does not expose this directly. Core regions only — distributed compute
   * regions do not support LISH via SSH.
   */
  getLishGatewayHost(region: string): string | null {
    const map: Record<string, string> = {
      "us-east": "lish-us-east.linode.com",
      "us-central": "lish-us-central.linode.com",
      "us-west": "lish-us-west.linode.com",
      "us-southeast": "lish-us-southeast.linode.com",
      "us-southeast-2": "lish-us-southeast.linode.com",
      "eu-west": "lish-eu-west.linode.com",
      "eu-central": "lish-eu-central.linode.com",
      "ap-northeast": "lish-ap-northeast.linode.com",
      "ap-south": "lish-ap-south.linode.com",
      "ap-southeast": "lish-ap-southeast.linode.com",
      "ap-west": "lish-ap-west.linode.com",
      "ca-central": "lish-ca-central.linode.com",
    };
    if (!region) return null;
    return map[region] || `lish-${region}.linode.com`;
  }

  /**
   * Run a one-shot command on a Linode via LISH-via-SSH. Used to bootstrap
   * the recovery environment (set root password / inject SSH key + start
   * sshd) silently during rescue mode, so the in-house SSH terminal and any
   * SSH client can connect to the recovery environment.
   *
   * Flow: open an interactive shell to the regional Lish gateway, write
   * `<linode-label> <command>`, wait briefly for execution, close.
   *
   * Requires `LISH_SSH_USERNAME` and `LISH_SSH_PRIVATE_KEY` env vars to be
   * configured, plus the public key registered under Cloud Manager → Profile
   * → LISH Console Settings.
   */
  async runLishBootstrap(
    providerInstanceId: number,
    command: string,
    apiToken?: string,
    options: { timeoutMs?: number; settleMs?: number } = {},
  ): Promise<void> {
    const username = config.LISH_SSH_USERNAME;
    const privateKey = config.LISH_SSH_PRIVATE_KEY;
    if (!username || !privateKey) {
      throw new Error(
        'LISH_SSH_USERNAME / LISH_SSH_PRIVATE_KEY are not configured; cannot run Lish bootstrap.',
      );
    }

    const instance = await this.getLinodeInstance(providerInstanceId, apiToken);
    const label = String(instance.label || '').trim();
    const region = String(instance.region || '').trim();
    if (!label) throw new Error('Linode instance has no label; cannot target via Lish.');
    if (!region) throw new Error('Linode instance has no region; cannot resolve Lish gateway.');

    const gateway = this.getLishGatewayHost(region);
    if (!gateway) throw new Error(`No Lish gateway mapping for region '${region}'.`);

    const timeoutMs = options.timeoutMs ?? 45_000;
    const settleMs = options.settleMs ?? 4_000;

    await new Promise<void>((resolve, reject) => {
      const ssh = new SSHClient();
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { ssh.end(); } catch {}
        reject(new Error(`Lish bootstrap timed out after ${Math.round(timeoutMs / 1000)}s`));
      }, timeoutMs);

      ssh.on('ready', () => {
        ssh.shell({ term: 'xterm-256color' }, (err, stream) => {
          if (err) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try { ssh.end(); } catch {}
            reject(new Error(`Lish shell open failed: ${err.message || String(err)}`));
            return;
          }

          // Drain stdout/stderr so the connection never backpressures.
          stream.on('data', () => {});
          stream.stderr?.on('data', () => {});

          // The Lish gateway attaches to the Linode whose label is the first
          // token, then runs the rest of the line in the serial console.
          stream.write(`${label} ${command}\n`);

          // Verify the LISH gateway actually attached to the expected Linode
          // by scanning early output for the label. A mismatch (e.g. wrong
          // label, gateway menu still showing, or error text) is logged as a
          // warning — it does not fail the bootstrap, which is settled on the
          // existing settleMs timer below.
          const promptCheckChunks: Buffer[] = [];
          let promptVerified = false;
          const onPromptData = (chunk: Buffer) => {
            if (promptVerified) return;
            promptCheckChunks.push(chunk);
            const text = Buffer.concat(promptCheckChunks).toString('utf8');
            // A Linode LISH bash prompt looks like `root@<label>:~#` and the
            // gateway echoes the label on attach; accept either marker.
            if (text.includes(`${label}:`) || text.includes(`@${label}`) || text.includes(` ${label} `)) {
              promptVerified = true;
            }
          };
          stream.on('data', onPromptData);
          setTimeout(() => {
            stream.off('data', onPromptData);
            if (!promptVerified) {
              console.error('[linodeService] runLishBootstrap prompt verification failed — label not seen in early output', {
                providerInstanceId,
                expectedLabel: label,
                region,
                outputPreview: Buffer.concat(promptCheckChunks).toString('utf8').slice(0, 200),
              });
            }
          }, 1500);

          setTimeout(() => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try { stream.end(); } catch {}
            try { ssh.end(); } catch {}
            resolve();
          }, settleMs);
        });
      });

      ssh.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { ssh.end(); } catch {}
        reject(new Error(`Lish SSH error: ${err.message || String(err)}`));
      });

      try {
        ssh.connect({
          host: gateway,
          port: 22,
          username,
          privateKey: Buffer.from(privateKey, 'utf8'),
          readyTimeout: 30_000,
          // Pin the LISH gateway host key. When no fingerprints are configured
          // getLishHostVerifier logs a warning and accepts (fail-closed only
          // if LISH_HOST_KEYS_REQUIRED=true).
          hostVerifier: getLishHostVerifier(region),
        });
      } catch (err) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Lish SSH connect threw: ${(err as Error).message || String(err)}`));
      }
    });
  }

  /**
   * Boot a Linode instance into rescue mode (Finnix recovery environment).
   * Linode API: POST /linode/instances/{linodeId}/rescue
   *
   * `devices` is optional — when omitted, Linode auto-assigns existing disks
   * to slots sda–sdg. When provided, each slot maps to either a disk or a
   * volume (not both). Slot `sdh` is reserved by the Finnix image.
   */
  async rescueLinodeInstance(
    instanceId: number,
    devices?: Record<string, { disk_id?: number; volume_id?: number }>,
    apiToken?: string,
  ): Promise<void> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const body = devices && Object.keys(devices).length > 0 ? { devices } : {};
      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/rescue`, {
        method: 'POST',
        headers: await this.getHeaders(token),
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        throw buildProviderApiError(response, `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      console.error('Error booting Linode instance into rescue mode:', error);
      throw error;
    }
  }

  /**
   * Resize a Linode instance to a different plan (type).
   * Linode API: POST /linode/instances/{linodeId}/resize
   *
   * The resize is asynchronous — Linode returns an empty 200 and the instance
   * enters the `migrating` status while the migration runs. `migration_type`
   * selects warm (stays online, reboots once; requires the instance to be
   * powered on) vs cold (shut down for the whole migration). `allow_auto_disk_resize`
   * only applies when resizing to a larger plan; Linode rejects auto-resize
   * on shrink, requiring the caller to shrink disks manually first.
   */
  async resizeLinodeInstance(
    instanceId: number,
    type: string,
    options?: { allow_auto_disk_resize?: boolean; migration_type?: 'warm' | 'cold' },
  ): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/resize`, {
        method: 'POST',
        headers: await this.getHeaders(),
        body: JSON.stringify({
          type,
          allow_auto_disk_resize: options?.allow_auto_disk_resize ?? true,
          migration_type: options?.migration_type ?? 'warm',
        }),
      });

      if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        throw buildProviderApiError(
          response,
          errorBody || `${response.status} ${response.statusText}`,
        );
      }
    } catch (error) {
      console.error('Error resizing Linode instance:', error);
      throw error;
    }
  }

  /**
   * Delete a Linode instance
   */
  async deleteLinodeInstance(instanceId: number): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}`, {
        method: 'DELETE',
        headers: await this.getHeaders(),
      });

      if (!response.ok) {
        throw buildProviderApiError(response, `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      console.error('Error deleting Linode instance:', error);
      throw error;
    }
  }

  /**
   * Rebuild a Linode instance with a new image
   * This wipes all disks and configs, then deploys the specified image.
   * Linode API: POST /linode/instances/{linodeId}/rebuild
   */
  async rebuildLinodeInstance(
    instanceId: number,
    rebuildRequest: RebuildLinodeRequest,
    apiToken?: string,
  ): Promise<LinodeInstance> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/linode/instances/${instanceId}/rebuild`, {
        method: 'POST',
        headers: await this.getHeaders(token),
        body: JSON.stringify(rebuildRequest),
      });

      if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        throw buildProviderApiError(
          response,
          errorBody || `${response.status} ${response.statusText}`,
        );
      }

      return await response.json() as LinodeInstance;
    } catch (error) {
      console.error('Error rebuilding Linode instance:', error);
      throw error;
    }
  }

  /**
   * Get all SSH keys for the account
   */
  async getSSHKeys(apiToken: string): Promise<Array<{ id: number; label: string; ssh_key: string; created: string }>> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/profile/sshkeys`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw buildProviderApiError(response, errorText || `${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      return data.data || [];
    } catch (error) {
      console.error('Error fetching Linode SSH keys:', error);
      throw error;
    }
  }

  /**
   * Create a new SSH key
   */
  async createSSHKey(apiToken: string, label: string, publicKey: string): Promise<{ id: number; label: string; ssh_key: string }> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/profile/sshkeys`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          label,
          ssh_key: publicKey,
        }),
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw buildProviderApiError(response, errorText || `${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      return data;
    } catch (error) {
      console.error('Error creating Linode SSH key:', error);
      throw error;
    }
  }

  /**
   * Update an SSH key's label.
   *
   * Per Linode's API, only the label can be updated — the key material
   * itself is immutable. This lets a rename stay a pure label update
   * instead of a delete+recreate, which would otherwise generate a brand
   * new provider-side key with a different id.
   */
  async updateSSHKey(apiToken: string, keyId: string, label: string): Promise<{ id: number; label: string; ssh_key: string }> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/profile/sshkeys/${keyId}`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ label }),
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw buildProviderApiError(response, errorText || `${response.status} ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error updating Linode SSH key label:', error);
      throw error;
    }
  }

  /**
   * Delete an SSH key
   */
  async deleteSSHKey(apiToken: string, keyId: string): Promise<void> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/profile/sshkeys/${keyId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw buildProviderApiError(response, errorText || `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      console.error('Error deleting Linode SSH key:', error);
      throw error;
    }
  }

  /**
   * Set up custom rDNS for a newly created VPS instance (DEPRECATED - use setupCustomRDNSAsync)
   * This will set the rDNS to use the configured rDNS domain domain instead of linodeusercontent.com
   */
  async setupCustomRDNS(instanceId: number): Promise<void> {
    console.warn('setupCustomRDNS is deprecated, use setupCustomRDNSAsync instead');
    return this.setupCustomRDNSAsync(instanceId, `instance-${instanceId}`);
  }

  /**
   * Set up custom rDNS for a newly created VPS instance (Async Background Version)
   * This will set the rDNS to use the configured rDNS domain domain instead of linodeusercontent.com
   * This method is designed to run in the background without blocking VPS creation
   */
  async setupCustomRDNSAsync(instanceId: number, label: string = `instance-${instanceId}`, baseDomain: string = config.RDNS_BASE_DOMAIN): Promise<void> {
    const logPrefix = `[rDNS-${instanceId}]`;

    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      console.log(`${logPrefix} Starting background rDNS setup for VPS ${label}`);

      // Wait until the instance has an IPv4 assigned (state doesn't need to be running)
      const maxStatusAttempts = 20; // up to ~10 minutes
      const statusIntervalMs = 30000; // 30 seconds
      let instance: LinodeInstance | null = null;
      for (let attempt = 1; attempt <= maxStatusAttempts; attempt++) {
        try {
          instance = await this.getLinodeInstance(instanceId);
          const hasIPv4 = Array.isArray(instance.ipv4) && instance.ipv4.length > 0;
          console.log(`${logPrefix} VPS check ${attempt}/${maxStatusAttempts}: status=${instance.status}, hasIPv4=${hasIPv4}`);
          if (hasIPv4) {
            break;
          }
          await new Promise(res => setTimeout(res, statusIntervalMs));
        } catch (statusErr) {
          logLinodeService(
            'warn',
            'Failed to fetch VPS detail during rDNS setup',
            { scope: logPrefix, attempt, maxStatusAttempts },
            statusErr,
          );
          if (attempt === maxStatusAttempts) {
            throw new Error('VPS detail fetch failed after maximum attempts');
          }
          await new Promise(res => setTimeout(res, statusIntervalMs));
        }
      }

      if (!instance || !Array.isArray(instance.ipv4) || instance.ipv4.length === 0) {
        console.warn(`${logPrefix} No IPv4 assigned after maximum attempts, skipping rDNS setup`);
        return;
      }

      // Get the primary public IPv4 address (first in the array)
      const primaryIPv4 = instance.ipv4[0];

      const customRDNS = rdnsFqdn(primaryIPv4, baseDomain);

      console.log(`${logPrefix} Setting up custom rDNS for ${primaryIPv4}: ${customRDNS}`);

      // Directly update the rDNS (same approach as manual editing)
      // No forward DNS check needed - Linode API handles this internally
      await this.updateIPAddressReverseDNS(primaryIPv4, customRDNS);

      console.log(`${logPrefix} Successfully set custom rDNS for VPS ${label} (${primaryIPv4}) to ${customRDNS}`);
    } catch (error) {
      logLinodeService(
        'error',
        'Error setting up custom rDNS for VPS',
        { scope: logPrefix, instanceId, label, baseDomain },
        error,
      );
      // Don't throw the error - we don't want rDNS setup failure to affect anything else
      // The VPS is still functional without custom rDNS
    }
  }

  // ── IP Address Management ──

  async listAllIPs(page: number = 1, pageSize: number = 100): Promise<LinodeListIPsResponse> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(
        `${this.baseUrl}/networking/ips?page=${page}&page_size=${pageSize}&skip_ipv6_rdns=false`,
        { headers: await this.getHeaders() }
      );

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      return (await response.json()) as LinodeListIPsResponse;
    } catch (error) {
      console.error('Error listing IPs:', error);
      throw error;
    }
  }

  async getIPAddress(address: string): Promise<LinodeIPAddress> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(
        `${this.baseUrl}/networking/ips/${encodeURIComponent(address)}`,
        { headers: await this.getHeaders() }
      );

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      return (await response.json()) as LinodeIPAddress;
    } catch (error) {
      logLinodeService('error', 'Error getting IP', { address }, error);
      throw error;
    }
  }

  async allocateIP(request: LinodeAllocateIPRequest): Promise<LinodeIPAddress> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/ips`, {
        method: 'POST',
        headers: await this.getHeaders(),
        body: JSON.stringify(request),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      return (await response.json()) as LinodeIPAddress;
    } catch (error) {
      console.error('Error allocating IP:', error);
      throw error;
    }
  }

  async deleteIPAddress(instanceId: number, address: string): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(
        `${this.baseUrl}/linode/instances/${instanceId}/ips/${encodeURIComponent(address)}`,
        { method: 'DELETE', headers: await this.getHeaders() }
      );

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      logLinodeService('error', 'Error deleting IP', { address, instanceId }, error);
      throw error;
    }
  }

  async assignIPs(request: LinodeAssignIPsRequest): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/ips/assign`, {
        method: 'POST',
        headers: await this.getHeaders(),
        body: JSON.stringify(request),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      console.error('Error assigning IPs:', error);
      throw error;
    }
  }

  async shareIPs(request: LinodeShareIPsRequest): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/ips/share`, {
        method: 'POST',
        headers: await this.getHeaders(),
        body: JSON.stringify(request),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      console.error('Error sharing IPs:', error);
      throw error;
    }
  }

  // ── Reserved Public IPv4 ──

  async listReservedIPs(apiToken?: string): Promise<import('../types/linode-reserved-ips.js').LinodeReservedIP[]> {
    type ReservedIP = import('../types/linode-reserved-ips.js').LinodeReservedIP;
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const all: ReservedIP[] = [];
      let page = 1;
      let totalPages = 1;

      while (page <= totalPages) {
        const response = await fetch(
          `${this.baseUrl}/networking/reserved/ips?page=${page}&page_size=100`,
          { headers: await this.getHeaders(token) },
        );
        if (!response.ok) {
          const text = await response.text().catch(() => '');
          throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
        }
        const body = (await response.json()) as {
          data?: ReservedIP[];
          pages?: number;
        };
        all.push(...(body.data || []));
        totalPages = Number(body.pages || 1);
        page += 1;
      }
      return all;
    } catch (error) {
      logLinodeService('error', 'Error listing reserved IPs', {}, error);
      throw error;
    }
  }

  async getReservedIP(address: string, apiToken?: string): Promise<import('../types/linode-reserved-ips.js').LinodeReservedIP> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }
      const response = await fetch(
        `${this.baseUrl}/networking/reserved/ips/${encodeURIComponent(address)}`,
        { headers: await this.getHeaders(token) },
      );
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return (await response.json()) as import('../types/linode-reserved-ips.js').LinodeReservedIP;
    } catch (error) {
      logLinodeService('error', 'Error getting reserved IP', { address }, error);
      throw error;
    }
  }

  async reserveIP(
    request: import('../types/linode-reserved-ips.js').LinodeReserveIPRequest,
    apiToken?: string,
  ): Promise<import('../types/linode-reserved-ips.js').LinodeReservedIP> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }
      const response = await fetch(`${this.baseUrl}/networking/reserved/ips`, {
        method: 'POST',
        headers: await this.getHeaders(token),
        body: JSON.stringify(request),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return (await response.json()) as import('../types/linode-reserved-ips.js').LinodeReservedIP;
    } catch (error) {
      logLinodeService('error', 'Error reserving IP', { region: request.region }, error);
      throw error;
    }
  }

  async updateReservedIP(
    address: string,
    body: { tags?: string[] },
    apiToken?: string,
  ): Promise<import('../types/linode-reserved-ips.js').LinodeReservedIP> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }
      const response = await fetch(
        `${this.baseUrl}/networking/reserved/ips/${encodeURIComponent(address)}`,
        {
          method: 'PUT',
          headers: await this.getHeaders(token),
          body: JSON.stringify(body),
        },
      );
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return (await response.json()) as import('../types/linode-reserved-ips.js').LinodeReservedIP;
    } catch (error) {
      logLinodeService('error', 'Error updating reserved IP', { address }, error);
      throw error;
    }
  }

  async unreserveIP(address: string, apiToken?: string): Promise<void> {
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }
      const response = await fetch(
        `${this.baseUrl}/networking/reserved/ips/${encodeURIComponent(address)}`,
        { method: 'DELETE', headers: await this.getHeaders(token) },
      );
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      logLinodeService('error', 'Error unreserving IP', { address }, error);
      throw error;
    }
  }

  async getReservedIPTypes(
    apiToken?: string,
  ): Promise<
    import('../types/linode-reserved-ips.js').LinodeReservedIPType[]
  > {
    type ReservedIPType = import('../types/linode-reserved-ips.js').LinodeReservedIPType;
    try {
      const token = await this.resolveDefaultToken(apiToken);
      if (!token) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }
      const response = await fetch(`${this.baseUrl}/networking/reserved/ips/types`, {
        headers: await this.getHeaders(token),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      const body = (await response.json()) as { data?: ReservedIPType[] };
      return body.data || [];
    } catch (error) {
      logLinodeService('error', 'Error fetching reserved IP types', {}, error);
      throw error;
    }
  }

  // ── IPv6 Management ──

  async listIPv6Pools(): Promise<LinodeIPv6Pool[]> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const all: LinodeIPv6Pool[] = [];
      let page = 1;
      let totalPages = 1;

      while (page <= totalPages) {
        const response = await fetch(
          `${this.baseUrl}/networking/ipv6/pools?page=${page}&page_size=100`,
          { headers: await this.getHeaders() }
        );

        if (!response.ok) {
          const text = await response.text().catch(() => '');
          throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
        }

        const payload = await response.json();
        const rows: any[] = Array.isArray(payload?.data) ? payload.data : [];
        all.push(...rows.map((r: any) => ({
          range: r.range,
          prefix: r.prefix ?? 0,
          region: r.region,
          route_target: r.route_target ?? null,
        })));

        totalPages = Number(payload?.pages ?? 1);
        if (!rows.length || page >= totalPages) break;
        page += 1;
      }

      return all;
    } catch (error) {
      console.error('Error listing IPv6 pools:', error);
      throw error;
    }
  }

  async listIPv6Ranges(): Promise<LinodeIPv6Range[]> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const all: LinodeIPv6Range[] = [];
      let page = 1;
      let totalPages = 1;

      while (page <= totalPages) {
        const response = await fetch(
          `${this.baseUrl}/networking/ipv6/ranges?page=${page}&page_size=100`,
          { headers: await this.getHeaders() }
        );

        if (!response.ok) {
          const text = await response.text().catch(() => '');
          throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
        }

        const payload = await response.json();
        const rows: any[] = Array.isArray(payload?.data) ? payload.data : [];
        all.push(...rows.map((r: any) => ({
          range: r.range,
          prefix: r.prefix ?? 64,
          region: r.region,
          route_target: r.route_target ?? null,
          is_bgp: r.is_bgp ?? false,
          linodes: Array.isArray(r.linodes) ? r.linodes : [],
          created: r.created ?? '',
        })));

        totalPages = Number(payload?.pages ?? 1);
        if (!rows.length || page >= totalPages) break;
        page += 1;
      }

      return all;
    } catch (error) {
      console.error('Error listing IPv6 ranges:', error);
      throw error;
    }
  }

  async getIPv6Range(range: string): Promise<LinodeIPv6Range> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(
        `${this.baseUrl}/networking/ipv6/ranges/${encodeURIComponent(range)}`,
        { headers: await this.getHeaders() }
      );

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      const payload = await response.json();
      return {
        range: payload?.range ?? range,
        prefix: payload?.prefix ?? 64,
        region: payload?.region ?? '',
        route_target: payload?.route_target ?? null,
        is_bgp: payload?.is_bgp ?? false,
        linodes: Array.isArray(payload?.linodes) ? payload.linodes : [],
        created: payload?.created ?? '',
      };
    } catch (error) {
      logLinodeService('error', 'Error getting IPv6 range', { range }, error);
      throw error;
    }
  }

  async createIPv6Range(request: LinodeCreateIPv6RangeRequest): Promise<{ range: string; route_target: string }> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(`${this.baseUrl}/networking/ipv6/ranges`, {
        method: 'POST',
        headers: await this.getHeaders(),
        body: JSON.stringify(request),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }

      return (await response.json()) as { range: string; route_target: string };
    } catch (error) {
      console.error('Error creating IPv6 range:', error);
      throw error;
    }
  }

  async deleteIPv6Range(range: string): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(
        `${this.baseUrl}/networking/ipv6/ranges/${encodeURIComponent(range)}`,
        { method: 'DELETE', headers: await this.getHeaders() }
      );

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      logLinodeService('error', 'Error deleting IPv6 range', { range }, error);
      throw error;
    }
  }

  // ── VLAN Management ──

  async listVLANs(): Promise<LinodeVLAN[]> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const all: LinodeVLAN[] = [];
      let page = 1;
      let totalPages = 1;

      while (page <= totalPages) {
        const response = await fetch(
          `${this.baseUrl}/networking/vlans?page=${page}&page_size=100`,
          { headers: await this.getHeaders() }
        );

        if (!response.ok) {
          const text = await response.text().catch(() => '');
          throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
        }

        const payload = await response.json();
        const rows: any[] = Array.isArray(payload?.data) ? payload.data : [];
        all.push(...rows.map((r: any) => ({
          label: r.label,
          region: r.region,
          linodes: Array.isArray(r.linodes) ? r.linodes : [],
          created: r.created ?? '',
        })));

        totalPages = Number(payload?.pages ?? 1);
        if (!rows.length || page >= totalPages) break;
        page += 1;
      }

      return all;
    } catch (error) {
      console.error('Error listing VLANs:', error);
      throw error;
    }
  }

  async deleteVLAN(regionId: string, label: string): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) {
        throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      }

      const response = await fetch(
        `${this.baseUrl}/networking/vlans/${encodeURIComponent(regionId)}/${encodeURIComponent(label)}`,
        { method: 'DELETE', headers: await this.getHeaders() }
      );

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      logLinodeService('error', 'Error deleting VLAN', { regionId, label }, error);
      throw error;
    }
  }

  // ========================
  // Disk Management
  // ========================

  async listDisks(instanceId: number, token?: string): Promise<any[]> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(
        `${this.baseUrl}/linode/instances/${instanceId}/disks`,
        { headers: await this.getHeaders(token) }
      );
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      const data = await response.json();
      return data.data ?? [];
    } catch (error) {
      logLinodeService('error', 'Error listing disks for instance', { instanceId }, error);
      throw error;
    }
  }

  async getDisk(instanceId: number, diskId: number, token?: string): Promise<any> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(
        `${this.baseUrl}/linode/instances/${instanceId}/disks/${diskId}`,
        { headers: await this.getHeaders(token) }
      );
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return response.json();
    } catch (error) {
      logLinodeService('error', 'Error getting disk for instance', { instanceId, diskId }, error);
      throw error;
    }
  }

  async createDisk(instanceId: number, params: {
    label: string;
    size: number;
    filesystem?: string;
    image?: string;
    root_pass?: string;
    authorized_keys?: string[];
    stackscript_id?: number;
    stackscript_data?: Record<string, string>;
  }, token?: string): Promise<any> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(
        `${this.baseUrl}/linode/instances/${instanceId}/disks`,
        { method: 'POST', headers: await this.getHeaders(token), body: JSON.stringify(params) }
      );
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return response.json();
    } catch (error) {
      logLinodeService('error', 'Error creating disk for instance', { instanceId }, error);
      throw error;
    }
  }

  async updateDisk(instanceId: number, diskId: number, params: {
    label?: string;
    filesystem?: string;
  }, token?: string): Promise<any> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(
        `${this.baseUrl}/linode/instances/${instanceId}/disks/${diskId}`,
        { method: 'PUT', headers: await this.getHeaders(token), body: JSON.stringify(params) }
      );
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return response.json();
    } catch (error) {
      logLinodeService('error', 'Error updating disk for instance', { instanceId, diskId }, error);
      throw error;
    }
  }

  async resizeDisk(instanceId: number, diskId: number, size: number, token?: string): Promise<any> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(
        `${this.baseUrl}/linode/instances/${instanceId}/disks/${diskId}/resize`,
        { method: 'POST', headers: await this.getHeaders(token), body: JSON.stringify({ size }) }
      );
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return response.json();
    } catch (error) {
      logLinodeService('error', 'Error resizing disk for instance', { instanceId, diskId }, error);
      throw error;
    }
  }

  async cloneDisk(instanceId: number, diskId: number, token?: string): Promise<any> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(
        `${this.baseUrl}/linode/instances/${instanceId}/disks/${diskId}/clone`,
        { method: 'POST', headers: await this.getHeaders(token) }
      );
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return response.json();
    } catch (error) {
      logLinodeService('error', 'Error cloning disk for instance', { instanceId, diskId }, error);
      throw error;
    }
  }

  async resetDiskPassword(instanceId: number, diskId: number, password: string, token?: string): Promise<any> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(
        `${this.baseUrl}/linode/instances/${instanceId}/disks/${diskId}/password`,
        { method: 'POST', headers: await this.getHeaders(token), body: JSON.stringify({ password }) }
      );
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return response.json();
    } catch (error) {
      logLinodeService('error', 'Error resetting disk password', { instanceId, diskId }, error);
      throw error;
    }
  }

  async deleteDisk(instanceId: number, diskId: number, token?: string): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(
        `${this.baseUrl}/linode/instances/${instanceId}/disks/${diskId}`,
        { method: 'DELETE', headers: await this.getHeaders(token) }
      );
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      logLinodeService('error', 'Error deleting disk for instance', { instanceId, diskId }, error);
      throw error;
    }
  }

  // ========================
  // Volume Management
  // ========================

  async listVolumes(page?: number, pageSize?: number): Promise<LinodeVolumesResponse> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const p = page ?? 1;
      const ps = pageSize ?? 100;
      const response = await fetch(
        `${this.baseUrl}/volumes?page=${p}&page_size=${ps}`,
        { headers: await this.getHeaders() }
      );
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return (await response.json()) as LinodeVolumesResponse;
    } catch (error) {
      console.error('Error listing volumes:', error);
      throw error;
    }
  }

  async createVolume(params: {
    label: string;
    size: number;
    region: string;
    linode_id?: number;
    config_id?: number;
    encryption?: 'enabled' | 'disabled';
    tags?: string[];
  }): Promise<LinodeVolume> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(`${this.baseUrl}/volumes`, {
        method: 'POST',
        headers: await this.getHeaders(),
        body: JSON.stringify(params),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return (await response.json()) as LinodeVolume;
    } catch (error) {
      console.error('Error creating volume:', error);
      throw error;
    }
  }

  async getVolume(volumeId: number): Promise<LinodeVolume> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(`${this.baseUrl}/volumes/${volumeId}`, {
        headers: await this.getHeaders(),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return (await response.json()) as LinodeVolume;
    } catch (error) {
      logLinodeService('error', 'Error getting volume', { volumeId }, error);
      throw error;
    }
  }

  async updateVolume(volumeId: number, params: { label?: string; tags?: string[] }): Promise<LinodeVolume> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(`${this.baseUrl}/volumes/${volumeId}`, {
        method: 'PUT',
        headers: await this.getHeaders(),
        body: JSON.stringify(params),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return (await response.json()) as LinodeVolume;
    } catch (error) {
      logLinodeService('error', 'Error updating volume', { volumeId }, error);
      throw error;
    }
  }

  async deleteVolume(volumeId: number): Promise<void> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(`${this.baseUrl}/volumes/${volumeId}`, {
        method: 'DELETE',
        headers: await this.getHeaders(),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
    } catch (error) {
      logLinodeService('error', 'Error deleting volume', { volumeId }, error);
      throw error;
    }
  }

  async attachVolume(volumeId: number, linodeId: number): Promise<LinodeVolume> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(`${this.baseUrl}/volumes/${volumeId}/attach`, {
        method: 'POST',
        headers: await this.getHeaders(),
        body: JSON.stringify({ linode_id: linodeId }),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return (await response.json()) as LinodeVolume;
    } catch (error) {
      logLinodeService('error', 'Error attaching volume', { volumeId, linodeId }, error);
      throw error;
    }
  }

  async detachVolume(volumeId: number): Promise<LinodeVolume> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(`${this.baseUrl}/volumes/${volumeId}/detach`, {
        method: 'POST',
        headers: await this.getHeaders(),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return (await response.json()) as LinodeVolume;
    } catch (error) {
      logLinodeService('error', 'Error detaching volume', { volumeId }, error);
      throw error;
    }
  }

  async resizeVolume(volumeId: number, size: number): Promise<LinodeVolume> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(`${this.baseUrl}/volumes/${volumeId}/resize`, {
        method: 'POST',
        headers: await this.getHeaders(),
        body: JSON.stringify({ size }),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return (await response.json()) as LinodeVolume;
    } catch (error) {
      logLinodeService('error', 'Error resizing volume', { volumeId }, error);
      throw error;
    }
  }

  async cloneVolume(volumeId: number, label: string): Promise<LinodeVolume> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(`${this.baseUrl}/volumes/${volumeId}/clone`, {
        method: 'POST',
        headers: await this.getHeaders(),
        body: JSON.stringify({ label }),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      return (await response.json()) as LinodeVolume;
    } catch (error) {
      logLinodeService('error', 'Error cloning volume', { volumeId }, error);
      throw error;
    }
  }

  async listVolumeTypes(): Promise<LinodeVolumeType[]> {
    try {
      if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
      const response = await fetch(`${this.baseUrl}/volumes/types`, {
        headers: await this.getHeaders(),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
      }
      const data = await response.json();
      return (data.data ?? []) as LinodeVolumeType[];
    } catch (error) {
      console.error('Error listing volume types:', error);
      throw error;
    }
  }

  // ---------------------------------------------------------------------
  // Account billing / maintenance / users / capacity (admin read-through)
  // ---------------------------------------------------------------------

  /**
   * Generic single-page GET against a Linode collection endpoint. Returns
   * the pagination envelope as-is (page/pages/results/data) — the caller
   * (admin route + DataGrid) drives paging, so unlike getLinodeStackScripts
   * this does not loop every page into one array.
   */
  private async getLinodePaginated<T>(
    path: string,
    params: { page?: number; pageSize?: number; filter?: Record<string, any> } = {},
  ): Promise<LinodePaginatedResult<T>> {
    if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');

    const search = new URLSearchParams();
    search.set('page', String(params.page ?? 1));
    search.set('page_size', String(params.pageSize ?? 25));

    const headers: Record<string, string> = { ...(await this.getHeaders() as Record<string, string>) };
    if (params.filter && Object.keys(params.filter).length > 0) {
      headers['X-Filter'] = JSON.stringify(params.filter);
    }

    const response = await fetch(`${this.baseUrl}${path}?${search.toString()}`, { headers });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    const rows: T[] = Array.isArray(data?.data) ? data.data : [];
    return {
      data: rows,
      page: Number(data?.page ?? params.page ?? 1),
      pages: Number(data?.pages ?? 1),
      results: Number(data?.results ?? rows.length),
    };
  }

  /** Generic single-resource GET (no pagination envelope). */
  private async getLinodeResource<T>(path: string): Promise<T> {
    if (!(await this.hasDefaultToken())) throw new Error('Linode API token not configured — add an active provider at /admin/compute/providers');
    const response = await fetch(`${this.baseUrl}${path}`, { headers: await this.getHeaders() });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw buildProviderApiError(response, text || `${response.status} ${response.statusText}`);
    }
    return (await response.json()) as T;
  }

  /** List account invoices (read-only — admin margin verification). */
  async getAccountInvoices(
    params: { page?: number; pageSize?: number } = {},
  ): Promise<LinodePaginatedResult<LinodeInvoice>> {
    try {
      return await this.getLinodePaginated<LinodeInvoice>('/account/invoices', params);
    } catch (error) {
      logLinodeService('error', 'Error fetching Linode account invoices', params, error);
      throw error;
    }
  }

  async getAccountInvoice(invoiceId: number): Promise<LinodeInvoiceDetail> {
    try {
      return await this.getLinodeResource<LinodeInvoiceDetail>(`/account/invoices/${invoiceId}`);
    } catch (error) {
      logLinodeService('error', 'Error fetching Linode invoice', { invoiceId }, error);
      throw error;
    }
  }

  async getAccountInvoiceItems(
    invoiceId: number,
    params: { page?: number; pageSize?: number } = {},
  ): Promise<LinodePaginatedResult<LinodeInvoiceItem>> {
    try {
      return await this.getLinodePaginated<LinodeInvoiceItem>(`/account/invoices/${invoiceId}/items`, params);
    } catch (error) {
      logLinodeService('error', 'Error fetching Linode invoice items', { invoiceId, ...params }, error);
      throw error;
    }
  }

  async getAccountPayments(
    params: { page?: number; pageSize?: number } = {},
  ): Promise<LinodePaginatedResult<LinodePayment>> {
    try {
      return await this.getLinodePaginated<LinodePayment>('/account/payments', params);
    } catch (error) {
      logLinodeService('error', 'Error fetching Linode account payments', params, error);
      throw error;
    }
  }

  /** Scheduled/emergency host maintenance affecting instances on this account. */
  async getAccountMaintenance(
    params: { page?: number; pageSize?: number } = {},
  ): Promise<LinodePaginatedResult<LinodeMaintenance>> {
    try {
      return await this.getLinodePaginated<LinodeMaintenance>('/account/maintenance', params);
    } catch (error) {
      logLinodeService('error', 'Error fetching Linode account maintenance', params, error);
      throw error;
    }
  }

  /** Staff/API users with access to the shared reseller Linode account. */
  async getAccountUsers(
    params: { page?: number; pageSize?: number } = {},
  ): Promise<LinodePaginatedResult<LinodeAccountUser>> {
    try {
      return await this.getLinodePaginated<LinodeAccountUser>('/account/users', params);
    } catch (error) {
      logLinodeService('error', 'Error fetching Linode account users', params, error);
      throw error;
    }
  }

  async getAccountUserGrants(username: string): Promise<LinodeUserGrants> {
    try {
      return await this.getLinodeResource<LinodeUserGrants>(`/account/users/${encodeURIComponent(username)}/grants`);
    } catch (error) {
      logLinodeService('error', 'Error fetching Linode user grants', { username }, error);
      throw error;
    }
  }

  async getOAuthClients(
    params: { page?: number; pageSize?: number } = {},
  ): Promise<LinodePaginatedResult<LinodeOAuthClient>> {
    try {
      return await this.getLinodePaginated<LinodeOAuthClient>('/account/oauth-clients', params);
    } catch (error) {
      logLinodeService('error', 'Error fetching Linode OAuth clients', params, error);
      throw error;
    }
  }

  /** Per-region/plan compute availability — capacity-planning signal. */
  async getRegionsAvailability(): Promise<LinodeRegionAvailability[]> {
    try {
      const result = await this.getLinodePaginated<LinodeRegionAvailability>('/regions/availability', { pageSize: 500 });
      return result.data;
    } catch (error) {
      logLinodeService('error', 'Error fetching Linode regions availability', undefined, error);
      throw error;
    }
  }

  /** Per-region service availability (which products this account can use where). */
  async getAccountAvailability(): Promise<LinodeAccountAvailability[]> {
    try {
      const result = await this.getLinodePaginated<LinodeAccountAvailability>('/account/availability', { pageSize: 500 });
      return result.data;
    } catch (error) {
      logLinodeService('error', 'Error fetching Linode account availability', undefined, error);
      throw error;
    }
  }

  /** Stretch: Cloud Pulse monitoring alert channels (notification targets). */
  async getMonitorAlertChannels(): Promise<Record<string, unknown>[]> {
    try {
      const result = await this.getLinodePaginated<Record<string, unknown>>('/monitor/alert-channels', { pageSize: 100 });
      return result.data;
    } catch (error) {
      logLinodeService('error', 'Error fetching Linode monitor alert channels', undefined, error);
      throw error;
    }
  }

  /** Stretch: Cloud Pulse monitoring alert definitions (thresholds/rules). */
  async getMonitorAlertDefinitions(): Promise<Record<string, unknown>[]> {
    try {
      const result = await this.getLinodePaginated<Record<string, unknown>>('/monitor/alert-definitions', { pageSize: 100 });
      return result.data;
    } catch (error) {
      logLinodeService('error', 'Error fetching Linode monitor alert definitions', undefined, error);
      throw error;
    }
  }

  /** Stretch: Cloud Pulse monitoring dashboards. */
  async getMonitorDashboards(): Promise<Record<string, unknown>[]> {
    try {
      const result = await this.getLinodePaginated<Record<string, unknown>>('/monitor/dashboards', { pageSize: 100 });
      return result.data;
    } catch (error) {
      logLinodeService('error', 'Error fetching Linode monitor dashboards', undefined, error);
      throw error;
    }
  }
}

export const linodeService = new LinodeService();
