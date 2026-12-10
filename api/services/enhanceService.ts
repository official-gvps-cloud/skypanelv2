import { config } from '../config/index.js';
import type { BackupDownloadKind, BackupStorageKind } from '../lib/hostingBackups.js';
import { getPlatformSetting } from './platformSettingsService.js';
import { decryptSecret } from '../lib/crypto.js';

// ============================================================
// Admin-editable credentials (platform_settings key 'enhance_credentials')
// ============================================================
// Env vars (ENHANCE_API_URL / ENHANCE_API_KEY) remain the initial seed/fallback;
// an admin-set row in platform_settings takes precedence once present.
// Cached briefly so the ~200 request-issuing methods below don't each pay a
// DB round trip — invalidated immediately on save via invalidateEnhanceCredentialsCache().
interface ResolvedEnhanceCredentials {
  apiUrl: string;
  apiKey: string;
}

let cachedCredentials: ResolvedEnhanceCredentials | null = null;
let cachedCredentialsAt = 0;
const CREDENTIALS_CACHE_TTL_MS = 30_000;

async function resolveEnhanceCredentials(): Promise<ResolvedEnhanceCredentials> {
  const now = Date.now();
  if (cachedCredentials && now - cachedCredentialsAt < CREDENTIALS_CACHE_TTL_MS) {
    return cachedCredentials;
  }

  const setting = await getPlatformSetting('enhance_credentials');
  const apiUrl = (typeof setting?.apiUrl === 'string' && setting.apiUrl.trim())
    ? (setting.apiUrl as string).trim()
    : config.ENHANCE_API_URL;

  let apiKey = config.ENHANCE_API_KEY;
  if (typeof setting?.apiKeyEncrypted === 'string' && setting.apiKeyEncrypted.trim()) {
    try {
      apiKey = decryptSecret(setting.apiKeyEncrypted as string, 'provider');
    } catch (err) {
      console.error('[EnhanceService] Failed to decrypt stored API key, falling back to env var:', err);
    }
  }

  cachedCredentials = { apiUrl, apiKey };
  cachedCredentialsAt = now;
  return cachedCredentials;
}

/** Call after writing a new row to platform_settings('enhance_credentials'). */
export function invalidateEnhanceCredentialsCache(): void {
  cachedCredentials = null;
  cachedCredentialsAt = 0;
}

export class EnhanceApiError extends Error {
  constructor(
    message: string,
    public statusCode?: number,
    public responseBody?: any
  ) {
    super(message);
    this.name = 'EnhanceApiError';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: any;
  headers?: Record<string, string>;
}

interface BinaryRequestOptions {
  method?: 'GET' | 'POST';
  body?: BodyInit | Buffer;
  headers?: Record<string, string>;
}

export interface EnhanceBinaryResponse {
  data: Buffer;
  contentType: string;
  contentDisposition?: string;
}

export class EnhanceService {
  private static async baseUrl(): Promise<string> {
    const { apiUrl } = await resolveEnhanceCredentials();
    const url = apiUrl.replace(/\/$/, '');
    return url.endsWith('/api') ? url : `${url}/api`;
  }

  private static buildQuery(params: Record<string, string | boolean | undefined>): string {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === 'undefined') {
        continue;
      }
      query.set(key, typeof value === 'boolean' ? (value ? 'true' : 'false') : value);
    }
    const serialized = query.toString();
    return serialized ? `?${serialized}` : '';
  }

  private static async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const { apiKey } = await resolveEnhanceCredentials();
    const url = `${await this.baseUrl()}${path}`;
    const method = options.method || 'GET';

    if (config.NODE_ENV !== 'production') {
      console.log(`[EnhanceAPI] ${method} ${url}`);
    }

    const response = await fetch(url, {
      method,
      headers: {
        'Authorization': `Bearer ${apiKey.replace(/^Bearer\s+/i, '')}`,
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        ...options.headers,
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    const responseText = await response.text();

    if (config.NODE_ENV !== 'production') {
      const bodyPreview = responseText.trim().slice(0, 500);
      console.log(`[EnhanceAPI] ${method} ${url} → ${response.status} (body ${responseText.length} chars)`);
      if (bodyPreview) {
        console.log(`[EnhanceAPI] Response preview:`, bodyPreview);
      }
    }

    const parseBody = () => {
      if (!responseText.trim()) return undefined;
      try {
        return JSON.parse(responseText);
      } catch {
        return responseText;
      }
    };

    if (!response.ok) {
      const body = parseBody();
      throw new EnhanceApiError(
        `Enhance API error: ${response.status} ${response.statusText}`,
        response.status,
        body
      );
    }

    if (response.status === 204 || !responseText.trim()) {
      return undefined as T;
    }

    return parseBody() as T;
  }

  private static async requestBinary(path: string, options: BinaryRequestOptions = {}): Promise<EnhanceBinaryResponse> {
    const { apiKey } = await resolveEnhanceCredentials();
    const url = `${await this.baseUrl()}${path}`;
    const method = options.method || 'GET';

    if (config.NODE_ENV !== 'production') {
      console.log(`[EnhanceAPI] ${method} ${url}`);
    }

    const response = await fetch(url, {
      method,
      headers: {
        'Authorization': `Bearer ${apiKey.replace(/^Bearer\s+/i, '')}`,
        'Accept': options.headers?.Accept ?? 'application/gzip',
        ...options.headers,
      },
      body: options.body,
    });

    if (!response.ok) {
      const responseText = await response.text();
      let body: any = responseText;
      try {
        body = responseText.trim() ? JSON.parse(responseText) : undefined;
      } catch {
        // Preserve raw error text for binary endpoints.
      }
      throw new EnhanceApiError(
        `Enhance API error: ${response.status} ${response.statusText}`,
        response.status,
        body,
      );
    }

    const data = Buffer.from(await response.arrayBuffer());
    return {
      data,
      contentType: response.headers.get('content-type') || 'application/gzip',
      contentDisposition: response.headers.get('content-disposition') || undefined,
    };
  }

  private static async requestRedirectUrl(path: string): Promise<string> {
    const { apiKey } = await resolveEnhanceCredentials();
    const url = `${await this.baseUrl()}${path}`;

    if (config.NODE_ENV !== 'production') {
      console.log(`[EnhanceAPI] GET ${url}`);
    }

    const response = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'Authorization': `Bearer ${apiKey.replace(/^Bearer\s+/i, '')}`,
        'Accept': 'application/json',
      },
    });

    const location = response.headers.get('location');
    if (location) {
      return location;
    }

    const responseText = await response.text();
    let body: any = responseText;
    try {
      body = responseText.trim() ? JSON.parse(responseText) : undefined;
    } catch {
      // Some redirect-style endpoints return a raw URL string.
    }

    if (!response.ok) {
      throw new EnhanceApiError(
        `Enhance API error: ${response.status} ${response.statusText}`,
        response.status,
        body,
      );
    }

    if (typeof body === 'string' && body.trim()) return body.trim();
    if (body && typeof body.url === 'string') return body.url;
    if (body && typeof body.redirectUrl === 'string') return body.redirectUrl;

    throw new EnhanceApiError('Enhance API did not return a redirect URL', response.status, body);
  }

  // ============================================================
  // Connectivity / Org
  // ============================================================
  static async getOrg(orgId: string) {
    return this.request<any>(`/orgs/${orgId}`);
  }

  static async getOrgLogins(orgId: string) {
    return this.request<any>(`/orgs/${orgId}/logins`);
  }

  static async getOrgMembers(orgId: string) {
    return this.request<any>(`/orgs/${orgId}/members`);
  }

  static async createOrgMember(orgId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/members`, {
      method: 'POST',
      body: data,
    });
  }

  static async getServerGroups(_orgId?: string) {
    // Enhance API: /servers/groups is a global endpoint (not org-scoped)
    const response = await this.request<any>(`/servers/groups`);
    return Array.isArray(response) ? response : (response?.items ?? []);
  }

  static async getServer(serverId: string) {
    return this.request<any>(`/servers/${serverId}`);
  }

  static async getEmailServerHostnameOverride(serverId: string) {
    return this.request<any>(`/servers/${serverId}/email/hostname_override`);
  }

  // ============================================================
  // DNS Nameservers
  // ============================================================

  /**
   * Get DNS nameserver info: returns the DNS pool IPs (from /v2/servers/dns_pool),
   * server hostnames/IPs for servers with the DNS role (from /servers), and the
   * public branding nameserver hostnames customers point domains at.
   */
  static async getDnsNameservers(): Promise<{
    ips: string[];
    servers: { hostname: string; ips: string[] }[];
    nameservers: string[];
  }> {
    // Fetch all in parallel; branding must fail soft so pool/servers still return.
    const [dnsPoolIps, serversResponse, brandingNameservers] = await Promise.all([
      this.request<string[]>(`/v2/servers/dns_pool`).catch(() => []),
      this.request<{ items?: any[]; total?: number } | any[]>(`/servers`),
      this.getBrandingNameServers().catch(() => [] as string[]),
    ]);

    const ips: string[] = Array.isArray(dnsPoolIps) ? dnsPoolIps : [];

    // Normalize servers response
    const serverList = Array.isArray(serversResponse)
      ? serversResponse
      : serversResponse?.items ?? [];

    // Filter to servers that have the DNS role enabled
    const dnsServers = serverList
      .filter((s: any) => s.roles?.dns === 'enabled' || s.roles?.dns?.state === 'enabled')
      .map((s: any) => ({
        hostname: s.hostname || '',
        ips: (Array.isArray(s.ips) ? s.ips : [])
          .filter((ip: any) => ip.isPrimary || true) // include all IPs
          .map((ip: any) => typeof ip === 'string' ? ip : ip.ip),
      }));

    return { ips, servers: dnsServers, nameservers: brandingNameservers };
  }

  // ============================================================
  // Staging Domains
  // ============================================================
  static async getStagingDomain(orgId: string): Promise<string | null> {
    try {
      const result = await this.request<{ domain?: string }>(`/orgs/${orgId}/staging-domain`);
      return typeof result?.domain === 'string' && result.domain.trim().length > 0
        ? result.domain.trim()
        : null;
    } catch (error) {
      // 404 means staging domain has not been set
      if (error instanceof EnhanceApiError && error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  // ============================================================
  // Logins
  // ============================================================
  static async getLogins(options?: { limit?: number; offset?: number }) {
    const params = new URLSearchParams();
    if (typeof options?.limit === 'number') {
      params.set('limit', String(options.limit));
    }
    if (typeof options?.offset === 'number') {
      params.set('offset', String(options.offset));
    }

    const suffix = params.toString() ? `?${params.toString()}` : '';
    return this.request<any>(`/logins${suffix}`);
  }

  static async createLogin(orgId: string, data: any) {
    const params = new URLSearchParams({ orgId });
    return this.request<any>(`/logins?${params.toString()}`, {
      method: 'POST',
      body: data,
    });
  }

  static async getPlans(orgId: string, options?: { limit?: number; offset?: number }) {
    const params = new URLSearchParams();
    if (typeof options?.limit === 'number') {
      params.set('limit', String(options.limit));
    }
    if (typeof options?.offset === 'number') {
      params.set('offset', String(options.offset));
    }
    const suffix = params.toString() ? `?${params.toString()}` : '';
    return this.request<any>(`/orgs/${orgId}/plans${suffix}`);
  }

  static async getAllPlans(orgId: string): Promise<any[]> {
    const allPlans: any[] = [];
    const limit = 100;
    let offset = 0;

    while (true) {
      const response = await this.getPlans(orgId, { limit, offset });
      const items = Array.isArray(response) ? response : response?.items || [];
      allPlans.push(...items);

      const total = typeof response?.total === 'number' ? response.total : items.length;
      offset += items.length;

      if (items.length === 0 || offset >= total) {
        break;
      }
    }

    return allPlans;
  }

  // ============================================================
  // Customers
  // ============================================================
  static async getOrgCustomers(orgId: string) {
    return this.request<any>(`/orgs/${orgId}/customers`);
  }

  static async createCustomer(orgId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/customers`, { method: 'POST', body: data });
  }

  // ============================================================
  // Customer Subscriptions
  // ============================================================
  static async getCustomerSubscriptions(orgId: string, customerOrgId: string) {
    return this.request<any>(`/orgs/${orgId}/customers/${customerOrgId}/subscriptions`);
  }

  static async createCustomerSubscription(orgId: string, customerOrgId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/customers/${customerOrgId}/subscriptions`, {
      method: 'POST',
      body: data,
    });
  }

  static async getSubscription(orgId: string, subscriptionId: string) {
    return this.request<any>(`/orgs/${orgId}/subscriptions/${subscriptionId}`);
  }

  static async updateSubscription(orgId: string, subscriptionId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/subscriptions/${subscriptionId}`, {
      method: 'PUT',
      body: data,
    });
  }

  static async deleteSubscription(orgId: string, subscriptionId: string, options?: { force?: boolean }) {
    const query = options?.force ? '?force=true' : '';
    return this.request<void>(`/orgs/${orgId}/subscriptions/${subscriptionId}${query}`, {
      method: 'DELETE',
    });
  }

  // ============================================================
  // Website Lifecycle
  // ============================================================
  static async getWebsites(
    orgId: string,
    options?: { search?: string; recursion?: "directCustomers" | "infinite"; limit?: number },
  ) {
    const params = this.buildQuery({
      search: options?.search,
      recursion: options?.recursion,
      limit: typeof options?.limit === "number" ? String(options.limit) : undefined,
    });
    return this.request<any>(`/orgs/${orgId}/websites${params}`);
  }

  static async createWebsite(orgId: string, data: any, options?: { kind?: string }) {
    const query = this.buildQuery({ kind: options?.kind });
    return this.request<any>(`/orgs/${orgId}/websites${query}`, { method: 'POST', body: data });
  }

  static async getWebsite(orgId: string, websiteId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}`);
  }

  static async pushWebsiteLive(orgId: string, websiteId: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/push-live`, {
      method: 'POST',
    });
  }

  static async getWebsiteWebserverKind(websiteId: string) {
    return this.request<string>(`/v2/websites/${websiteId}/webserver_kind`);
  }

  static async getSiteAccessToken(orgId: string, websiteId: string) {
    return this.request<string>(`/orgs/${orgId}/websites/${websiteId}/access-tokens`, {
      method: 'POST',
    });
  }

  static async getWebsiteServerDomains(orgId: string, websiteId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/server_domains`);
  }

  static async updateWebsite(orgId: string, websiteId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}`, {
      method: 'PATCH',
      body: data,
    });
  }

  static async deleteWebsite(orgId: string, websiteId: string, options?: { force?: boolean }) {
    const query = options?.force ? '?force=true' : '';
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}${query}`, { method: 'DELETE' });
  }

  static async getInstallableApps(orgId: string, subscriptionId: string | number) {
    return this.request<any>(`/orgs/${orgId}/subscriptions/${subscriptionId}/installable-apps`);
  }

  // ============================================================
  // Domain Availability
  // ============================================================
  static async checkDomain(orgId: string, domain: string) {
    return this.request<{ status: string; websiteId?: string }>(
      `/orgs/${orgId}/domains/check`,
      { method: 'POST', body: { domain } },
    );
  }

  // ============================================================
  // Domain Mappings
  // ============================================================
  static async getWebsiteDomainMappings(orgId: string, websiteId: string, options?: { withSsl?: boolean }) {
    const params = options?.withSsl ? '?withSsl=true' : '';
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/domains${params}`);
  }

  static async createWebsiteMappedDomain(orgId: string, websiteId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/domains`, {
      method: 'POST',
      body: data,
    });
  }

  static async getWebsiteDomainMapping(orgId: string, websiteId: string, domainId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/domains/${domainId}`);
  }

  static async updateWebsiteDomainMapping(orgId: string, websiteId: string, domainId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/domains/${domainId}`, {
      method: 'PATCH',
      body: data,
    });
  }

  static async deleteWebsiteDomainMapping(orgId: string, websiteId: string, domainId: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/domains/${domainId}`, {
      method: 'DELETE',
    });
  }

  static async updateWebsitePrimaryDomain(orgId: string, websiteId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/domains/primary`, {
      method: 'PUT',
      body: data,
    });
  }

  // ============================================================
  // DNS
  // ============================================================
  static async getWebsiteDomainDnsZone(orgId: string, websiteId: string, domainId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/domains/${domainId}/dns-zone`);
  }

  static async getWebsiteDomainDnsQuery(orgId: string, websiteId: string, domainId: string, options?: { resolveDepth?: string }) {
    const params = this.buildQuery({ resolveDepth: options?.resolveDepth });
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/domains/${domainId}/dns-query${params}`);
  }

  static async updateWebsiteDomainDnsZone(orgId: string, websiteId: string, domainId: string, data: any) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/domains/${domainId}/dns-zone`, {
      method: 'PATCH',
      body: data,
    });
  }

  static async enableWebsiteDomainDnssec(orgId: string, websiteId: string, domainId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/domains/${domainId}/dns-zone/dnssec`, {
      method: 'POST',
    });
  }

  static async disableWebsiteDomainDnssec(orgId: string, websiteId: string, domainId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/domains/${domainId}/dns-zone/dnssec`, {
      method: 'DELETE',
    });
  }

  static async createWebsiteDomainDnsZoneRecord(orgId: string, websiteId: string, domainId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/domains/${domainId}/dns-zone/records`, {
      method: 'POST',
      body: data,
    });
  }

  static async updateWebsiteDomainDnsZoneRecord(orgId: string, websiteId: string, domainId: string, recordId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/domains/${domainId}/dns-zone/records/${recordId}`, {
      method: 'PATCH',
      body: data,
    });
  }

  static async deleteWebsiteDomainDnsZoneRecord(orgId: string, websiteId: string, domainId: string, recordId: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/domains/${domainId}/dns-zone/records/${recordId}`, {
      method: 'DELETE',
    });
  }

  // ============================================================
  // Cloudflare
  // ============================================================
  static async getCloudflareApiKeys(orgId: string) {
    return this.request<any[]>(`/orgs/${orgId}/cloudflare`);
  }

  static async createCloudflareApiKey(orgId: string, data: { token: string; friendlyName: string }) {
    return this.request<string>(`/orgs/${orgId}/cloudflare`, {
      method: 'POST',
      body: data,
    });
  }

  static async updateCloudflareApiKey(orgId: string, keyId: string, data: { token?: string; friendlyName?: string }) {
    return this.request<void>(`/orgs/${orgId}/cloudflare/${keyId}`, {
      method: 'PUT',
      body: data,
    });
  }

  static async deleteCloudflareApiKey(orgId: string, keyId: string) {
    return this.request<void>(`/orgs/${orgId}/cloudflare/${keyId}`, {
      method: 'DELETE',
    });
  }

  static async getCloudflareKeyAffectedDomains(orgId: string, keyId: string) {
    return this.request<string[]>(`/orgs/${orgId}/cloudflare/${keyId}`);
  }

  static async getDomainCloudflareApiKey(orgId: string, domainId: string) {
    return this.request<any>(`/orgs/${orgId}/domains/${domainId}/cloudflare`);
  }

  static async setDomainCloudflareApiKey(orgId: string, domainId: string, keyId: string) {
    return this.request<void>(`/orgs/${orgId}/domains/${domainId}/cloudflare`, {
      method: 'PUT',
      body: keyId,
    });
  }

  static async deleteDomainCloudflareApiKey(orgId: string, domainId: string) {
    return this.request<void>(`/orgs/${orgId}/domains/${domainId}/cloudflare`, {
      method: 'DELETE',
    });
  }

  static async getDomainCloudflareNameServers(orgId: string, domainId: string) {
    return this.request<{ nameServers: string[]; status: string }>(
      `/orgs/${orgId}/domains/${domainId}/cloudflare/nameservers`,
    );
  }

  // ============================================================
  // Email
  // ============================================================
  static async getWebsiteEmails(orgId: string, websiteId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/emails`);
  }

  static async createWebsiteEmail(orgId: string, websiteId: string, domainId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/domains/${domainId}/emails`, {
      method: 'POST',
      body: data,
    });
  }

  static async getWebsiteEmail(orgId: string, websiteId: string, emailAddress: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/emails/${encodeURIComponent(emailAddress)}`);
  }

  static async updateWebsiteEmail(orgId: string, websiteId: string, emailAddress: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/emails/${encodeURIComponent(emailAddress)}`, {
      method: 'PATCH',
      body: data,
    });
  }

  static async deleteWebsiteEmail(orgId: string, websiteId: string, emailAddress: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/emails/${encodeURIComponent(emailAddress)}`, {
      method: 'DELETE',
    });
  }

  static async getWebsiteEmailClientConf(orgId: string, websiteId: string, emailAddress: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/emails/${encodeURIComponent(emailAddress)}/client-conf`);
  }

  static async getWebsiteEmailSsoUrl(orgId: string, websiteId: string, emailAddress: string) {
    return this.requestRedirectUrl(`/orgs/${orgId}/websites/${websiteId}/emails/${encodeURIComponent(emailAddress)}/sso`);
  }

  static async getWebsiteEmailAutoresponder(orgId: string, websiteId: string, emailAddress: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/emails/${encodeURIComponent(emailAddress)}/autoresponder`);
  }

  static async createWebsiteEmailAutoresponder(orgId: string, websiteId: string, emailAddress: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/emails/${encodeURIComponent(emailAddress)}/autoresponder`, {
      method: 'POST',
      body: data,
    });
  }

  static async deleteWebsiteEmailAutoresponder(orgId: string, websiteId: string, emailAddress: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/emails/${encodeURIComponent(emailAddress)}/autoresponder`, {
      method: 'DELETE',
    });
  }

  static async getEmailSpamThresholds(websiteId: string, emailAddress: string) {
    return this.request<any>(`/websites/${websiteId}/emails/${encodeURIComponent(emailAddress)}/spam_thresholds`);
  }

  static async setEmailSpamThresholds(websiteId: string, emailAddress: string, data: any) {
    return this.request<any>(`/websites/${websiteId}/emails/${encodeURIComponent(emailAddress)}/spam_thresholds`, {
      method: 'PUT',
      body: data,
    });
  }

  // ============================================================
  // PHP
  // ============================================================
  static async getWebsiteLsphpSettings(websiteId: string) {
    return this.request<any>(`/websites/${websiteId}/lsphp_settings`);
  }

  static async setWebsiteLsphpSettings(websiteId: string, data: any) {
    return this.request<any>(`/websites/${websiteId}/lsphp_settings`, {
      method: 'PUT',
      body: data,
    });
  }

  static async restartWebsitePhp(websiteId: string) {
    return this.request<any>(`/v2/websites/${websiteId}/restart_php`, {
      method: 'POST',
    });
  }

  static async getWebsitePhpErrorLog(websiteId: string) {
    return this.request<string>(`/websites/${websiteId}/php_error_log`);
  }

  static async getWebsiteEnabledPhpExtensions(websiteId: string) {
    return this.request<string[]>(`/websites/${websiteId}/php_extensions`);
  }

  static async getWebsiteAvailablePhpExtensions(websiteId: string) {
    return this.request<string[]>(`/websites/${websiteId}/available_php_extensions`);
  }

  static async getBuiltInPhpExtensions(websiteId: string) {
    return this.request<string[]>(`/websites/${websiteId}/built_in_php_extensions`);
  }

  static async enableWebsitePhpExtension(websiteId: string, name: string) {
    return this.request<any>(`/websites/${websiteId}/php_extensions`, {
      method: 'POST',
      body: name,
    });
  }

  static async disableWebsitePhpExtension(websiteId: string, name: string) {
    return this.request<any>(`/websites/${websiteId}/php_extensions`, {
      method: 'DELETE',
      body: name,
    });
  }

  static async getWebsiteSetting(orgId: string, websiteId: string, kind: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/settings/${kind}`);
  }

  static async setWebsiteSetting(orgId: string, websiteId: string, kind: string, key: string, value: any) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/settings/${kind}/${key}`, {
      method: 'PUT',
      body: value,
    });
  }

  static async deleteWebsiteSetting(orgId: string, websiteId: string, kind: string, key: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/settings/${kind}/${key}`, {
      method: 'DELETE',
    });
  }

  static async getWebsiteIoncubeStatus(websiteId: string) {
    return this.request<boolean>(`/v2/websites/${websiteId}/ioncube`);
  }

  static async setWebsiteIoncubeStatus(websiteId: string, enabled: boolean) {
    return this.request<any>(`/v2/websites/${websiteId}/ioncube`, {
      method: 'PUT',
      body: enabled,
    });
  }

  static async getWebsiteRedisState(websiteId: string) {
    return this.request<boolean>(`/v2/websites/${websiteId}/redis`);
  }

  static async setWebsiteRedisState(websiteId: string, enabled: boolean) {
    return this.request<any>(`/v2/websites/${websiteId}/redis`, {
      method: 'PUT',
      body: enabled,
    });
  }

  static async getWebsiteMetrics(orgId: string, websiteId: string, params?: { start?: string; end?: string; granularity?: string }) {
    const qs = new URLSearchParams();
    if (params?.start) qs.set('start', params.start);
    if (params?.end) qs.set('end', params.end);
    if (params?.granularity) qs.set('granularity', params.granularity);
    const query = qs.toString();
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/metrics${query ? '?' + query : ''}`);
  }

  static async getDomainNginxFastCgi(domainId: string) {
    return this.request<boolean>(`/v2/domains/${domainId}/nginx_fastcgi`);
  }

  static async setDomainNginxFastCgi(domainId: string, enabled: boolean) {
    return this.request<any>(`/v2/domains/${domainId}/nginx_fastcgi`, {
      method: 'PUT',
      body: enabled,
    });
  }

  static async clearDomainNginxFastCgi(domainId: string) {
    return this.request<any>(`/v2/domains/${domainId}/nginx_fastcgi`, {
      method: 'DELETE',
    });
  }

  static async getDomainNginxFastCgiExcludedPaths(domainId: string) {
    return this.request<string[]>(`/v2/domains/${domainId}/nginx_fastcgi_excluded_paths`);
  }

  static async addDomainNginxFastCgiExcludedPath(domainId: string, path: string) {
    return this.request<any>(`/v2/domains/${domainId}/nginx_fastcgi_excluded_paths`, {
      method: 'POST',
      body: path,
    });
  }

  static async deleteDomainNginxFastCgiExcludedPath(domainId: string, path: string) {
    return this.request<any>(`/v2/domains/${domainId}/nginx_fastcgi_excluded_paths?path=${encodeURIComponent(path)}`, {
      method: 'DELETE',
    });
  }

  static async getWebsiteDomainModSecStatus(domainId: string) {
    return this.request<{ enabled: boolean }>(`/v2/domains/${domainId}/modsec_status`);
  }

  static async setWebsiteDomainModSecStatus(domainId: string, enabled: boolean) {
    return this.request<any>(`/v2/domains/${domainId}/modsec_status`, {
      method: 'PUT',
      body: { enabled },
    });
  }

  static async getWebsiteDomainVhost(domainId: string) {
    return this.request<{ contents: string; webserver: 'apache' | 'nginx' }>(`/v2/domains/${domainId}/vhost`);
  }

  static async setWebsiteDomainVhost(domainId: string, data: { contents: string; webserver: 'apache' | 'nginx' }) {
    return this.request<any>(`/v2/domains/${domainId}/vhost`, {
      method: 'PUT',
      body: data,
    });
  }

  static async deleteWebsiteDomainVhost(domainId: string, webserver: 'apache' | 'nginx') {
    return this.request<any>(`/v2/domains/${domainId}/vhost`, {
      method: 'DELETE',
      body: { webserver },
    });
  }

  static async getWebsiteHtaccessRewrites(orgId: string, websiteId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/htaccess`);
  }

  static async updateWebsiteHtaccessRewrites(orgId: string, websiteId: string, data: any) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/htaccess`, {
      method: 'PATCH',
      body: data,
    });
  }

  static async getWebsiteHtaccessIpsRule(orgId: string, websiteId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/htaccess/ips`);
  }

  static async updateWebsiteHtaccessIpsRule(orgId: string, websiteId: string, data: any) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/htaccess/ips`, {
      method: 'PUT',
      body: data,
    });
  }

  static async getDomainWebserverRewrites(domainId: string) {
    return this.request<any>(`/v2/domains/${domainId}/webserver_rewrites`);
  }

  static async setDomainWebserverRewrite(domainId: string, data: any) {
    return this.request<any>(`/v2/domains/${domainId}/webserver_rewrites`, {
      method: 'PUT',
      body: data,
    });
  }

  static async deleteDomainWebserverRewrite(domainId: string, path: string) {
    return this.request<any>(`/v2/domains/${domainId}/webserver_rewrites?path=${encodeURIComponent(path)}`, {
      method: 'DELETE',
    });
  }

  // ============================================================
  // Node / Apps
  // ============================================================
  static async getWebsiteApps(orgId: string, websiteId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps`);
  }

  static async createWebsiteApp(orgId: string, websiteId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps`, {
      method: 'POST',
      body: data,
    });
  }

  static async deleteWebsiteApp(orgId: string, websiteId: string, appId: string, options?: { backupBeforeOperation?: boolean }) {
    const params = this.buildQuery({
      backupBeforeOperation: typeof options?.backupBeforeOperation === 'boolean' ? options.backupBeforeOperation : undefined,
    });
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}${params}`, {
      method: 'DELETE',
    });
  }

  // ============================================================
  // OpenClaw (AI gateway app — website-scoped, NO org prefix)
  // Enhance OAS: info, sso, devices, approve, rotate_token, provider_keys.
  // Enhance 12.25.8 removed device_auth_enabled (token-only / auto-disable
  // pairing). Device pairing is always required; SkyPanel auto-approves the
  // chat bridge device via GET devices + PUT approve (openclawGateway.ts).
  // Endpoints are /websites/{website_id}/... with no /orgs/{org_id} prefix.
  // ============================================================
  static async getOpenclawInfo(websiteId: string) {
    return this.request<{ token: string; device_auth_enabled?: boolean }>(
      `/websites/${websiteId}/openclaw/info`,
    );
  }

  static async getOpenclawSsoUrl(websiteId: string) {
    // The Enhance endpoint returns a 302 redirect; requestRedirectUrl reads
    // the Location header and returns the gateway/dashboard URL as a string.
    // Its origin is the OpenClaw gateway origin (reused by the chat bridge).
    return this.requestRedirectUrl(`/websites/${websiteId}/openclaw/sso`);
  }

  static async getOpenclawDevices(websiteId: string) {
    return this.request<{ pending?: any[]; paired?: any[] }>(
      `/websites/${websiteId}/openclaw/devices`,
    );
  }

  static async approveOpenclawDevice(websiteId: string, requestId: string) {
    return this.request<void>(`/websites/${websiteId}/openclaw/approve`, {
      method: 'PUT',
      body: requestId,
    });
  }

  static async rotateOpenclawToken(websiteId: string) {
    return this.request<string>(`/websites/${websiteId}/openclaw/rotate_token`, {
      method: 'POST',
    });
  }

  static async getOpenclawProviderKeys(websiteId: string) {
    return this.request<{
      openAi?: string;
      xAi?: string;
      anthropic?: string;
      gemini?: string;
      openrouter?: string;
    }>(`/websites/${websiteId}/openclaw/provider_keys`);
  }

  static async setOpenclawProviderKeys(websiteId: string, data: {
    openAi?: string;
    xAi?: string;
    anthropic?: string;
    gemini?: string;
    openrouter?: string;
  }) {
    return this.request<void>(`/websites/${websiteId}/openclaw/provider_keys`, {
      method: 'PUT',
      body: data,
    });
  }

  // ------------------------------------------------------------
  // OpenClaw gateway agents, listed via the Gateway WebSocket protocol's
  // `agents.list` RPC (openclawGateway.ts handles the v4 handshake + device
  // pairing). Never returns an empty list; the route wraps this and falls
  // back to "main" on any failure.
  // ------------------------------------------------------------
  static async getOpenclawModels(websiteId: string, enhanceOrgId?: string): Promise<{ id: string; label: string }[]> {
    const { listOpenclawAgents } = await import('./openclawGateway.js');
    return listOpenclawAgents(websiteId, enhanceOrgId);
  }

  static async createWebsitePersistentApp(websiteId: string, data: any) {
    return this.request<any>(`/websites/${websiteId}/apps/persistent`, {
      method: 'POST',
      body: data,
    });
  }

  static async getWebsitePersistentApps(websiteId: string) {
    return this.request<any>(`/websites/${websiteId}/apps/persistent`);
  }

  static async updateWebsitePersistentApp(websiteId: string, appId: string, data: any) {
    return this.request<any>(`/websites/${websiteId}/apps/persistent/${appId}`, {
      method: 'PATCH',
      body: data,
    });
  }

  static async getWebsitePersistentAppLog(websiteId: string, appId: string) {
    return this.request<any>(`/websites/${websiteId}/apps/persistent/${appId}`);
  }

  static async deleteWebsitePersistentApp(websiteId: string, appId: string) {
    return this.request<void>(`/websites/${websiteId}/apps/persistent/${appId}`, {
      method: 'DELETE',
    });
  }

  static async installWebsiteNvm(websiteId: string) {
    return this.request<any>(`/websites/${websiteId}/apps/node`, { method: 'POST' });
  }

  static async getPossibleNodeVersions(websiteId: string) {
    return this.request<string[]>(`/websites/${websiteId}/apps/node/possible_versions`);
  }

  static async getInstalledNodeVersions(websiteId: string) {
    return this.request<string[]>(`/websites/${websiteId}/apps/node/versions`);
  }

  static async installNodeVersion(websiteId: string, version: string) {
    return this.request<any>(`/websites/${websiteId}/apps/node/versions`, { method: 'POST', body: version });
  }

  static async setDefaultNodeVersion(websiteId: string, version: string) {
    return this.request<any>(`/websites/${websiteId}/apps/node/versions/default`, { method: 'PUT', body: version });
  }

  // ============================================================
  // WordPress
  // ============================================================
  static async getWordpressInstallations(orgId: string, websiteId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/wordpress`);
  }

  static async getWordpressSettings(orgId: string, websiteId: string, appId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress`);
  }

  static async updateWordpressSettings(orgId: string, websiteId: string, appId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress`, {
      method: 'PATCH',
      body: data,
    });
  }

  static async updateWordpressAppVersion(orgId: string, websiteId: string, appId: string, _data?: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/version`, {
      method: 'PATCH',
    });
  }

  static async getWordpressAppVersion(orgId: string, websiteId: string, appId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/version`);
  }

  static async getWordpressMaintenanceMode(appId: string) {
    return this.request<any>(`/v2/apps/${appId}/wordpress/maintenance-mode`);
  }

  static async setWordpressMaintenanceMode(appId: string, mode: 'activate' | 'deactivate') {
    return this.request<any>(`/v2/apps/${appId}/wordpress/maintenance-mode`, {
      method: 'PUT',
      body: mode,
    });
  }

  static async getWordpressUsers(orgId: string, websiteId: string, appId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/users`);
  }

  static async createWordpressUser(orgId: string, websiteId: string, appId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/users`, {
      method: 'POST',
      body: data,
    });
  }

  static async updateWordpressUser(orgId: string, websiteId: string, appId: string, userId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/users/${userId}`, {
      method: 'PATCH',
      body: data,
    });
  }

  static async deleteWordpressUser(orgId: string, websiteId: string, appId: string, userId: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/users/${userId}`, {
      method: 'DELETE',
    });
  }

  static async getWordpressUserSsoUrl(orgId: string, websiteId: string, appId: string, userId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/users/${userId}/sso`);
  }

  static async getWordpressConfig(orgId: string, websiteId: string, appId: string, wpOption: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/wp-config/${encodeURIComponent(wpOption)}`);
  }

  static async setWordpressConfig(orgId: string, websiteId: string, appId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/wp-config`, {
      method: 'PUT',
      body: data,
    });
  }

  static async getWordpressPlugins(orgId: string, websiteId: string, appId: string, options?: { refreshCache?: boolean }) {
    const params = this.buildQuery({
      refreshCache: options?.refreshCache,
    });
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/plugins${params}`);
  }

  static async installWordpressPlugin(orgId: string, websiteId: string, appId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/plugins`, {
      method: 'POST',
      body: data,
    });
  }

  static async deleteWordpressPlugin(orgId: string, websiteId: string, appId: string, pluginId: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/plugins/${encodeURIComponent(pluginId)}`, {
      method: 'DELETE',
    });
  }

  static async updateWordpressPluginSettings(orgId: string, websiteId: string, appId: string, pluginId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/plugins/${encodeURIComponent(pluginId)}`, {
      method: 'PATCH',
      body: data,
    });
  }

  static async updateWordpressPluginToLatest(orgId: string, websiteId: string, appId: string, pluginId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/plugins/${encodeURIComponent(pluginId)}/version`, {
      method: 'PATCH',
    });
  }

  static async getWordpressThemes(orgId: string, websiteId: string, appId: string, options?: { refreshCache?: boolean }) {
    const params = this.buildQuery({
      refreshCache: options?.refreshCache,
    });
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/themes${params}`);
  }

  static async installWordpressTheme(orgId: string, websiteId: string, appId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/themes`, {
      method: 'POST',
      body: data,
    });
  }

  static async deleteWordpressTheme(orgId: string, websiteId: string, appId: string, themeId: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/themes/${encodeURIComponent(themeId)}`, {
      method: 'DELETE',
    });
  }

  static async updateWordpressTheme(orgId: string, websiteId: string, appId: string, themeId: string, _data?: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/themes/${encodeURIComponent(themeId)}/update`, {
      method: 'POST',
    });
  }

  static async activateWordpressTheme(orgId: string, websiteId: string, appId: string, themeId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/themes/${encodeURIComponent(themeId)}/activate`, {
      method: 'POST',
    });
  }

  static async setWordpressThemeAutoUpdateStatus(orgId: string, websiteId: string, appId: string, themeId: string, enabled: boolean) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/wordpress/themes/${encodeURIComponent(themeId)}/auto_update`, {
      method: 'PATCH',
      body: enabled,
    });
  }

  // ============================================================
  // Joomla
  // ============================================================
  static async getJoomlaInfo(orgId: string, websiteId: string, appId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/joomla/info`);
  }

  static async getJoomlaUsers(orgId: string, websiteId: string, appId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/joomla/users`);
  }

  static async createJoomlaUser(orgId: string, websiteId: string, appId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/joomla/users`, {
      method: 'POST',
      body: data,
    });
  }

  static async deleteJoomlaUser(orgId: string, websiteId: string, appId: string, username: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/joomla/users/${encodeURIComponent(username)}`, {
      method: 'DELETE',
    });
  }

  static async resetJoomlaUserPassword(orgId: string, websiteId: string, appId: string, username: string, password: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/joomla/users/${encodeURIComponent(username)}/password`, {
      method: 'PUT',
      body: password,
    });
  }

  static async updateJoomlaUsername(orgId: string, websiteId: string, appId: string, username: string, newUsername: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/joomla/users/${encodeURIComponent(username)}/username`, {
      method: 'PUT',
      body: newUsername,
    });
  }

  static async updateJoomlaEmailAddress(orgId: string, websiteId: string, appId: string, username: string, email: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/apps/${appId}/joomla/users/${encodeURIComponent(username)}/email`, {
      method: 'PUT',
      body: email,
    });
  }

  // ============================================================
  // MySQL
  // ============================================================
  static async getWebsiteMysqlDbs(orgId: string, websiteId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/mysql-dbs`);
  }

  static async createWebsiteMysqlDb(orgId: string, websiteId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/mysql-dbs`, { method: 'POST', body: data });
  }

  static async getWebsiteMysqlDb(orgId: string, websiteId: string, dbName: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/mysql-dbs/${encodeURIComponent(dbName)}`);
  }

  static async deleteWebsiteMysqlDb(orgId: string, websiteId: string, dbName: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/mysql-dbs/${encodeURIComponent(dbName)}`, { method: 'DELETE' });
  }

  static async getWebsiteMysqlDbSso(orgId: string, websiteId: string, dbName: string, options?: { shouldRedirect?: boolean }) {
    const params = this.buildQuery({
      shouldRedirect: typeof options?.shouldRedirect === 'boolean' ? options.shouldRedirect : undefined,
    });
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/mysql-dbs/${encodeURIComponent(dbName)}/sso${params}`);
  }

  static async downloadWebsiteMysqlSql(orgId: string, websiteId: string, dbName: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/mysql-dbs/${encodeURIComponent(dbName)}/sql`);
  }

  static async getWebsiteMysqlUsers(orgId: string, websiteId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/mysql-users`);
  }

  static async createWebsiteMysqlUser(orgId: string, websiteId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/mysql-users`, { method: 'POST', body: data });
  }

  static async updateWebsiteMysqlUser(orgId: string, websiteId: string, username: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/mysql-users/${encodeURIComponent(username)}`, { method: 'PUT', body: data });
  }

  static async deleteWebsiteMysqlUser(orgId: string, websiteId: string, username: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/mysql-users/${encodeURIComponent(username)}`, { method: 'DELETE' });
  }

  static async updateWebsiteMysqlUserPrivileges(orgId: string, websiteId: string, username: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/mysql-users/${encodeURIComponent(username)}/privileges`, { method: 'PUT', body: data });
  }

  static async createWebsiteMysqlUserAccessHosts(orgId: string, websiteId: string, username: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/mysql-users/${encodeURIComponent(username)}/access-hosts`, { method: 'POST', body: data });
  }

  static async deleteWebsiteMysqlUserAccessHosts(orgId: string, websiteId: string, username: string, data: any) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/mysql-users/${encodeURIComponent(username)}/access-hosts`, { method: 'DELETE', body: data });
  }

  static async uploadWebsiteMysqlSql(websiteId: string, dbId: string, data: BodyInit | Buffer, options?: { force?: boolean; contentType?: string }) {
    const params = this.buildQuery({
      force: typeof options?.force === 'boolean' ? options.force : undefined,
    });
    return this.requestBinary(`/v2/websites/${websiteId}/mysql/${encodeURIComponent(dbId)}/sql${params}`, {
      method: 'POST',
      body: data,
      headers: {
        'Accept': 'application/json',
        ...(options?.contentType ? { 'Content-Type': options.contentType } : {}),
      },
    });
  }

  // ============================================================
  // PostgreSQL
  // ============================================================
  static async getWebsitePostgresqlDbs(orgId: string, websiteId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/postgresql-dbs`);
  }

  static async createWebsitePostgresqlDb(orgId: string, websiteId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/postgresql-dbs`, { method: 'POST', body: data });
  }

  static async deleteWebsitePostgresqlDb(orgId: string, websiteId: string, dbName: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/postgresql-dbs/${encodeURIComponent(dbName)}`, { method: 'DELETE' });
  }

  static async getWebsitePostgresqlUsers(orgId: string, websiteId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/postgresql-users`);
  }

  static async createWebsitePostgresqlUser(orgId: string, websiteId: string, data: { username: string; password: string }) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/postgresql-users`, { method: 'POST', body: data });
  }

  static async updateWebsitePostgresqlUser(orgId: string, websiteId: string, username: string, data: { password: string }) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/postgresql-users/${encodeURIComponent(username)}`, { method: 'PATCH', body: data });
  }

  static async deleteWebsitePostgresqlUser(orgId: string, websiteId: string, username: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/postgresql-users/${encodeURIComponent(username)}`, { method: 'DELETE' });
  }

  // Spec: POST /privileges body is a raw JSON string (the db name). The route accepts
  // { dbName } from clients for consistency with the other DB endpoints, but Enhance
  // requires a bare quoted string on the wire — JSON.stringify(string) produces exactly
  // that. Do NOT change this to forward an object; it would break the grant.
  static async grantWebsitePostgresqlUserPrivileges(orgId: string, websiteId: string, username: string, dbName: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/postgresql-users/${encodeURIComponent(username)}/privileges`, {
      method: 'POST',
      body: dbName,
    });
  }

  static async revokeWebsitePostgresqlUserPrivileges(orgId: string, websiteId: string, username: string, dbName: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/postgresql-users/${encodeURIComponent(username)}/privileges/${encodeURIComponent(dbName)}`, { method: 'DELETE' });
  }

  // ============================================================
  // FTP
  // ============================================================
  static async getWebsiteFtpUsers(orgId: string, websiteId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/ftp/users`);
  }

  static async createWebsiteFtpUser(orgId: string, websiteId: string, data: any, options?: { createHome?: boolean }) {
    const params = this.buildQuery({
      createHome: typeof options?.createHome === 'boolean' ? options.createHome : undefined,
    });
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/ftp/users${params}`, { method: 'POST', body: data });
  }

  static async getWebsiteFtpUser(orgId: string, websiteId: string, username: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/ftp/users/${encodeURIComponent(username)}`);
  }

  static async updateWebsiteFtpUser(orgId: string, websiteId: string, username: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/ftp/users/${encodeURIComponent(username)}`, { method: 'PATCH', body: data });
  }

  static async deleteWebsiteFtpUser(orgId: string, websiteId: string, username: string, options?: { deleteHome?: boolean }) {
    const params = this.buildQuery({
      deleteHome: typeof options?.deleteHome === 'boolean' ? options.deleteHome : undefined,
    });
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/ftp/users/${encodeURIComponent(username)}${params}`, { method: 'DELETE' });
  }

  // ============================================================
  // SSL
  // ============================================================
  static async createWebsiteDomainLetsencryptCerts(_orgId: string, _websiteId: string, domainId: string) {
    return this.request<any>(`/v2/domains/${domainId}/letsencrypt`, { method: 'POST' });
  }

  static async createWebsiteMailDomainLetsencryptCerts(_orgId: string, _websiteId: string, domainId: string) {
    return this.request<any>(`/v2/domains/${domainId}/letsencrypt_mail`, { method: 'POST' });
  }

  static async getWebsiteDomainSsl(_orgId: string, _websiteId: string, domainId: string) {
    return this.request<any>(`/v2/domains/${domainId}/ssl`);
  }

  static async uploadWebsiteDomainSsl(_orgId: string, _websiteId: string, domainId: string, data: any) {
    return this.request<any>(`/v2/domains/${domainId}/ssl`, { method: 'POST', body: data });
  }

  static async getWebsiteDomainMailSsl(_orgId: string, _websiteId: string, domainId: string) {
    return this.request<any>(`/v2/domains/${domainId}/mail_ssl`);
  }

  static async uploadWebsiteDomainMailSsl(_orgId: string, _websiteId: string, domainId: string, data: any) {
    return this.request<any>(`/v2/domains/${domainId}/mail_ssl`, { method: 'POST', body: data });
  }

  static async setWebsiteDomainForceSsl(_orgId: string, _websiteId: string, domainId: string, enabled: boolean) {
    return this.request<any>(`/v2/domains/${domainId}/ssl/force_ssl`, { method: 'PUT', body: enabled });
  }

  // ============================================================
  // SSO
  // ============================================================
  static async getMemberSsoLink(orgId: string, memberId: string) {
    return this.request<string>(`/orgs/${orgId}/members/${memberId}/sso`, { method: 'GET' });
  }

  // ============================================================
  // Backups
  // ============================================================
  static async getWebsiteBackups(orgId: string, websiteId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/backups`);
  }

  static async backupWebsite(orgId: string, websiteId: string, data?: { includeEmails?: boolean }) {
    const includeEmails = typeof data?.includeEmails === 'boolean' ? data.includeEmails : undefined;
    const params = typeof includeEmails === 'boolean' ? `?includeEmails=${includeEmails ? 'true' : 'false'}` : '';
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/backups${params}`, {
      method: 'POST',
      body: {},
    });
  }

  static async getWebsiteBackup(orgId: string, websiteId: string, backupId: string, options?: { storageKind?: BackupStorageKind }) {
    const params = this.buildQuery({ storageKind: options?.storageKind });
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/backups/${backupId}${params}`);
  }

  static async restoreWebsiteBackup(
    orgId: string,
    websiteId: string,
    backupId: string,
    data?: { includeEmails?: boolean; storageKind?: BackupStorageKind },
  ) {
    // Whitelist only known Enhance restore query params — never forward
    // arbitrary client body keys upstream.
    const includeEmails = typeof data?.includeEmails === 'boolean' ? data.includeEmails : undefined;
    const storageKind = data?.storageKind;
    const params = this.buildQuery({
      includeEmails,
      storageKind,
    });
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/backups/${backupId}${params}`, {
      method: 'PUT',
      body: {},
    });
  }

  static async deleteWebsiteBackup(orgId: string, websiteId: string, backupId: string, options?: { storageKind?: BackupStorageKind }) {
    const params = this.buildQuery({ storageKind: options?.storageKind });
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/backups/${backupId}${params}`, {
      method: 'DELETE',
    });
  }

  static async getWebsiteBackupStatus(orgId: string, websiteId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/status/backup`);
  }

  static async getWebsiteRestoreStatus(orgId: string, websiteId: string, backupId: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/backups/${backupId}/restore_status`);
  }

  static async getWebsiteBackupDirectoryTree(orgId: string, websiteId: string, backupId: string, offset?: string) {
    const params = this.buildQuery({ offset });
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/backups/${backupId}/directory_tree${params}`);
  }

  static async downloadWebsiteBackup(websiteId: string, backupDownloadKind: BackupDownloadKind = 'website') {
    const params = this.buildQuery({ backupDownloadKind });
    return this.requestBinary(`/websites/${websiteId}/backup/download${params}`);
  }

  static async uploadWebsiteBackup(websiteId: string, data: Buffer) {
    return this.requestBinary(`/websites/${websiteId}/backup/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/gzip',
      },
      body: data,
    });
  }

  static async getBackupsDisabled(websiteId: string) {
    return this.request<any>(`/websites/${websiteId}/backups_disabled`);
  }

  static async setBackupsDisabled(websiteId: string, disabled: boolean) {
    return this.request<any>(`/websites/${websiteId}/backups_disabled`, {
      method: 'PUT',
      body: disabled,
    });
  }

  // ============================================================
  // Cron
  // ============================================================
  static async getCrontab(orgId: string, websiteId: string) {
    // Enhance returns 204 *with a JSON body* for crontab GET (the OAS marks
    // the success response 204 but still sends CrontabFullListing). The
    // generic request() short-circuits on 204, so parse the body here.
    const { apiKey } = await resolveEnhanceCredentials();
    const url = `${await this.baseUrl()}/orgs/${orgId}/websites/${websiteId}/crontab`;
    const response = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${apiKey.replace(/^Bearer\s+/i, '')}`,
        'Accept': 'application/json',
      },
    });
    const text = await response.text();
    if (!response.ok) {
      let body: any;
      try { body = text.trim() ? JSON.parse(text) : undefined; } catch { body = text; }
      throw new EnhanceApiError(
        `Enhance API error: ${response.status} ${response.statusText}`,
        response.status,
        body,
      );
    }
    if (!text.trim()) return { items: [] };
    try {
      return JSON.parse(text);
    } catch {
      return { items: [] };
    }
  }

  static async updateCrontab(orgId: string, websiteId: string, data: any) {
    // Enhance's PATCH is insert/update-by-line-number, NOT a full replace —
    // omitting a line does NOT delete it. To get true replace semantics (which
    // is what the panel frontend assumes), we DELETE the entire crontab first,
    // then re-PATCH the desired items. If the desired items array is empty,
    // the DELETE alone clears everything.
    await this.request<void>(`/orgs/${orgId}/websites/${websiteId}/crontab`, {
      method: 'DELETE',
    });

    const items = Array.isArray(data?.items) ? data.items : [];
    if (items.length > 0) {
      await this.request<any>(`/orgs/${orgId}/websites/${websiteId}/crontab`, {
        method: 'PATCH',
        body: { items },
      });
    }
  }

  static async deleteCrontab(orgId: string, websiteId: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/crontab`, {
      method: 'DELETE',
    });
  }

  // Controls whether a website can edit its own crontab from inside the
  // container (e.g. via the `crontab` shell command). Independent of the
  // control-plane crontab API above — the panel can always manage the crontab.
  static async getContainerCronEnabled(websiteId: string) {
    return this.request<boolean>(`/websites/${websiteId}/container_cron_enabled`);
  }

  static async setContainerCronEnabled(websiteId: string, enabled: boolean) {
    return this.request<void>(`/websites/${websiteId}/container_cron_enabled`, {
      method: 'PUT',
      body: enabled,
    });
  }

  // ============================================================
  // SSH Keys (per-website)
  // ============================================================
  static async getWebsiteSshKeys(orgId: string, websiteId: string, options?: { sanitize?: boolean }) {
    const params = this.buildQuery({
      sanitize: typeof options?.sanitize === 'boolean' ? options.sanitize : undefined,
    });
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/ssh/keys${params}`);
  }

  static async createWebsiteSshKey(orgId: string, websiteId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/ssh/keys`, {
      method: 'POST',
      body: data,
    });
  }

  static async deleteWebsiteSshKey(orgId: string, websiteId: string, keyId: string) {
    return this.request<void>(`/orgs/${orgId}/websites/${websiteId}/ssh/keys/${keyId}`, {
      method: 'DELETE',
    });
  }

  static async updateWebsiteSshKey(orgId: string, websiteId: string, keyId: string, data: any) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/ssh/keys/${keyId}`, {
      method: 'PATCH',
      body: data,
    });
  }

  static async authorizeWebsiteSshPassword(orgId: string, websiteId: string, newPassword: string) {
    return this.request<any>(`/orgs/${orgId}/websites/${websiteId}/ssh/password`, {
      method: 'POST',
      body: { newPassword },
    });
  }

  // ============================================================
  // Bandwidth
  // ============================================================
  static async getSubscriptionBandwidth(orgId: string, subscriptionId: string | number, options?: { refreshCache?: boolean }) {
    const params = this.buildQuery({
      refreshCache: typeof options?.refreshCache === 'boolean' ? options.refreshCache : undefined,
    });
    return this.request<any>(`/orgs/${orgId}/subscriptions/${subscriptionId}/bandwidth${params}`);
  }

  // ============================================================
  // Org Verification
  // ============================================================
  static async orgExists(orgId: string): Promise<boolean> {
    try {
      await this.getOrg(orgId);
      return true;
    } catch (error) {
      if (error instanceof EnhanceApiError && error.statusCode === 404) {
        return false;
      }
      throw error;
    }
  }

  // ============================================================
  // Server / Node Fleet Admin
  // ============================================================
  static async getServers(options?: { offset?: number; limit?: number; sortBy?: string; sortOrder?: string }) {
    const params = this.buildQuery({
      offset: typeof options?.offset === 'number' ? String(options.offset) : undefined,
      limit: typeof options?.limit === 'number' ? String(options.limit) : undefined,
      sortBy: options?.sortBy,
      sortOrder: options?.sortOrder,
    });
    return this.request<{ items: any[]; total: number }>(`/servers${params}`);
  }

  static async configureServer(serverId: string, data: { friendlyName?: string; group?: string }) {
    return this.request<void>(`/servers/${serverId}`, { method: 'PATCH', body: data });
  }

  static async deleteServer(serverId: string) {
    return this.request<void>(`/servers/${serverId}`, { method: 'DELETE' });
  }

  static async setServerDecommissioned(serverId: string) {
    return this.request<void>(`/servers/${serverId}/decommissioned`, { method: 'PUT' });
  }

  static async getServerStatus(serverId: string) {
    return this.request<{ status: string }>(`/servers/${serverId}/status`);
  }

  static async setServerStatus(serverId: string, action: 'gracefulReboot' | 'forceReboot') {
    return this.request<void>(`/servers/${serverId}/status`, { method: 'POST', body: { action } });
  }

  static async getRegistrationKey() {
    return this.request<string>(`/servers/registration-key`);
  }

  static async getInstallCmd() {
    return this.request<{ cmd: string }>(`/servers/install-cmd`);
  }

  static async getDnsPoolIps() {
    return this.request<string[]>(`/v2/servers/dns_pool`);
  }

  /**
   * Reseller nameserver domains (GET /branding → Branding.nameServers) — the
   * public DNS hostnames (e.g. ns1.example.com) customers point their domains
   * at. Each hostname is expected to A-record to one of the DNS pool IPs.
   */
  static async getBrandingNameServers(): Promise<string[]> {
    const branding = await this.request<{ nameServers?: unknown }>('/branding');
    return Array.isArray(branding?.nameServers)
      ? branding.nameServers.filter((ns): ns is string => typeof ns === 'string' && ns.trim() !== '')
      : [];
  }

  /**
   * DNS pool with names: the pool IPs (/v2/servers/dns_pool) plus the
   * reseller nameserver domains. The branding lookup fails soft — a branding
   * error must not take the IP list down with it.
   */
  static async getDnsPool(): Promise<{ ips: string[]; nameservers: string[] }> {
    const [ips, nameservers] = await Promise.all([
      this.request<string[]>(`/v2/servers/dns_pool`),
      this.getBrandingNameServers().catch(() => [] as string[]),
    ]);
    return {
      ips: Array.isArray(ips) ? ips : [],
      nameservers,
    };
  }

  static async getServerRoles(serverId: string) {
    return this.request<any>(`/servers/${serverId}/roles`);
  }

  static async getServerRole(serverId: string, role: string) {
    return this.request<any>(`/servers/${serverId}/roles/${role}`);
  }

  static async installServerRole(serverId: string, role: string, data?: any) {
    return this.request<void>(`/servers/${serverId}/roles/${role}`, { method: 'PUT', body: data });
  }

  static async updateServerRole(serverId: string, role: string, data: any) {
    return this.request<void>(`/servers/${serverId}/roles/${role}`, { method: 'PATCH', body: data });
  }

  static async uninstallServerRole(serverId: string, role: string) {
    return this.request<void>(`/servers/${serverId}/roles/${role}`, { method: 'DELETE' });
  }

  static async getWebserverKind(serverId: string) {
    return this.request<{ webserverKind: string }>(`/servers/${serverId}/webserver`);
  }

  static async setWebserverKind(serverId: string, webserverKind: string) {
    return this.request<void>(`/servers/${serverId}/webserver`, { method: 'PUT', body: { webserverKind } });
  }

  static async getServerModSecurityStatus(serverId: string) {
    return this.request<{ enabled: boolean }>(`/v2/servers/${serverId}/modsec_status`);
  }

  static async setServerModSecurityStatus(serverId: string, enabled: boolean) {
    return this.request<void>(`/v2/servers/${serverId}/modsec_status`, { method: 'PUT', body: { enabled } });
  }

  static async getOwaspRulesVersion(serverId: string) {
    return this.request<{ current: string; available: string }>(`/v2/servers/${serverId}/owasp`);
  }

  static async updateOwaspRules(serverId: string) {
    return this.request<void>(`/v2/servers/${serverId}/owasp`, { method: 'POST' });
  }

  static async getServerModSecurityConfig(serverId: string) {
    return this.request<string>(`/v2/servers/${serverId}/modsec_conf`);
  }

  static async setServerModSecurityConfig(serverId: string, config_: string) {
    return this.request<void>(`/v2/servers/${serverId}/modsec_conf`, { method: 'PUT', body: config_ });
  }

  static async resetServerModSecurityConfig(serverId: string) {
    return this.request<void>(`/v2/servers/${serverId}/modsec_conf`, { method: 'DELETE' });
  }

  static async getSpamIpWhitelist(serverId: string) {
    return this.request<string[]>(`/servers/${serverId}/spam/ip_whitelist`);
  }

  static async addSpamIpWhitelist(serverId: string, ip: string) {
    return this.request<void>(`/servers/${serverId}/spam/ip_whitelist`, { method: 'POST', body: ip });
  }

  static async deleteSpamIpWhitelist(serverId: string, ip: string) {
    return this.request<void>(`/servers/${serverId}/spam/ip_whitelist`, { method: 'DELETE', body: ip });
  }

  static async getSmtpRateLimitHourly(serverId: string) {
    return this.request<number>(`/servers/${serverId}/spam/smtp_rate_limit_hourly`);
  }

  static async setSmtpRateLimitHourly(serverId: string, value: number) {
    return this.request<void>(`/servers/${serverId}/spam/smtp_rate_limit_hourly`, { method: 'PUT', body: value });
  }

  static async getWebsiteGeneratedRateLimitHourly(serverId: string) {
    return this.request<number | null>(`/servers/${serverId}/spam/website_generated_rate_limit_hourly`);
  }

  static async setWebsiteGeneratedRateLimitHourly(serverId: string, value: number | null) {
    return this.request<void>(`/servers/${serverId}/spam/website_generated_rate_limit_hourly`, { method: 'PUT', body: value });
  }

  static async getSystemPackageUpdateInfo(serverId: string) {
    return this.request<any>(`/servers/${serverId}/packages/update`);
  }

  static async updateSystemPackage(serverId: string, name: string) {
    return this.request<void>(`/servers/${serverId}/packages/update`, { method: 'PUT', body: { name } });
  }

  static async getServerHistoricStats(serverId: string, options?: { start?: string; end?: string }) {
    const params = this.buildQuery({ start: options?.start, end: options?.end });
    return this.request<{ items: any[] }>(`/servers/${serverId}/historic-stats${params}`);
  }

  static async getServerUptime(serverId: string) {
    return this.request<{ uptime: number }>(`/servers/${serverId}/uptime`);
  }

  static async getServerLoad(serverId: string) {
    return this.request<{ load: number }>(`/servers/${serverId}/load`);
  }

  static async getServerIowait(serverId: string) {
    return this.request<{ ioWait?: number; load?: number }>(`/servers/${serverId}/iowait`);
  }

  static async getServerDiskUsage(serverId: string) {
    return this.request<{ disks: any[] }>(`/servers/${serverId}/disk-usage`);
  }

  static async getServerMemoryUsage(serverId: string) {
    return this.request<any>(`/servers/${serverId}/memory-usage`);
  }

  static async getServerNetworkStats(serverId: string) {
    return this.request<{ latency: number; packetLoss: number }>(`/servers/${serverId}/network-stats`);
  }

  // ============================================================
  // Login Policy, Admin Lockdown, Orchd Settings & Security Reports
  // (platform-wide, not org- or server-scoped)
  // ============================================================
  static async getOrchdLogSettings() {
    return this.request<{ limit: string }>(`/settings/orchd/logs`);
  }

  static async setOrchdLogSettings(limit: string) {
    return this.request<void>(`/settings/orchd/logs`, { method: 'PUT', body: { limit } });
  }

  static async getProhibitedDomains() {
    return this.request<string>(`/settings/orchd/prohibited_domains`);
  }

  static async setProhibitedDomains(domains: string) {
    return this.request<void>(`/settings/orchd/prohibited_domains`, { method: 'PUT', body: domains });
  }

  static async getOrchdLoginPolicySettings() {
    return this.request<any>(`/settings/orchd/login-policy/settings`);
  }

  static async setOrchdLoginPolicySettings(data: any) {
    return this.request<void>(`/settings/orchd/login-policy/settings`, { method: 'PUT', body: data });
  }

  static async getOrchdLoginPolicyIpWhitelist() {
    return this.request<{ ipList: string[] }>(`/settings/orchd/login-policy/ip-whitelist`);
  }

  static async setOrchdLoginPolicyIpWhitelist(ipList: string[]) {
    return this.request<void>(`/settings/orchd/login-policy/ip-whitelist`, { method: 'PUT', body: { ipList } });
  }

  static async getOrchdLoginPolicyIpBlacklist() {
    return this.request<{ ipList: string[] }>(`/settings/orchd/login-policy/ip-blacklist`);
  }

  static async setOrchdLoginPolicyIpBlacklist(ipList: string[]) {
    return this.request<void>(`/settings/orchd/login-policy/ip-blacklist`, { method: 'PUT', body: { ipList } });
  }

  static async getOrchdLoginPolicyEmailWhitelist() {
    return this.request<{ emailList: string[] }>(`/settings/orchd/login-policy/email-whitelist`);
  }

  static async setOrchdLoginPolicyEmailWhitelist(emailList: string[]) {
    return this.request<void>(`/settings/orchd/login-policy/email-whitelist`, { method: 'PUT', body: { emailList } });
  }

  static async getOrchdLoginPolicyEmailBlacklist() {
    return this.request<{ emailList: string[] }>(`/settings/orchd/login-policy/email-blacklist`);
  }

  static async setOrchdLoginPolicyEmailBlacklist(emailList: string[]) {
    return this.request<void>(`/settings/orchd/login-policy/email-blacklist`, { method: 'PUT', body: { emailList } });
  }

  static async getAdminLockdownStatus() {
    return this.request<boolean>(`/settings/orchd/admin-lockdown/status`);
  }

  static async setAdminLockdownStatus(enabled: boolean) {
    return this.request<void>(`/settings/orchd/admin-lockdown/status`, { method: 'PUT', body: enabled });
  }

  static async getAdminLockdownList() {
    return this.request<string>(`/settings/orchd/admin-lockdown/list`);
  }

  static async setAdminLockdownList(list: string) {
    return this.request<void>(`/settings/orchd/admin-lockdown/list`, { method: 'PUT', body: list });
  }

  static async getLoginPolicyBlockedIps() {
    return this.request<Record<string, { blockedUntil?: number | string; currentFailures?: number; allFailures?: number }>>(
      `/reports/orchd/login-policy/blocked-ips`,
    );
  }

  static async getLoginPolicyBlockedLogins() {
    return this.request<Record<string, { blockedUntil?: number | string; currentFailures?: number; allFailures?: number }>>(
      `/reports/orchd/login-policy/blocked-logins`,
    );
  }

  // ============================================================
  // Plan Resources / Allowances / Selections (reseller-level, per plan)
  // ============================================================
  static async getPlan(orgId: string, planId: string) {
    return this.request<any>(`/orgs/${orgId}/plans/${planId}`);
  }

  static async createPlanResources(orgId: string, planId: string, resources: Array<{ name: string; total?: number }>) {
    return this.request<void>(`/orgs/${orgId}/plans/${planId}/resources`, { method: 'POST', body: resources });
  }

  static async updatePlanResource(orgId: string, planId: string, name: string, resource: { name: string; total?: number }) {
    return this.request<void>(`/orgs/${orgId}/plans/${planId}/resources/${name}`, { method: 'PUT', body: resource });
  }

  static async createPlanAllowances(orgId: string, planId: string, allowances: Array<{ name: string }>) {
    return this.request<void>(`/orgs/${orgId}/plans/${planId}/allowances`, { method: 'POST', body: allowances });
  }

  static async deletePlanAllowance(orgId: string, planId: string, name: string) {
    return this.request<void>(`/orgs/${orgId}/plans/${planId}/allowances/${name}`, { method: 'DELETE' });
  }

  static async createPlanSelections(orgId: string, planId: string, selections: Array<{ name: string; value: string }>) {
    return this.request<void>(`/orgs/${orgId}/plans/${planId}/selections`, { method: 'POST', body: selections });
  }

  static async updatePlanSelection(orgId: string, planId: string, name: string, selection: { name: string; value: string }) {
    return this.request<void>(`/orgs/${orgId}/plans/${planId}/selections/${name}`, { method: 'PUT', body: selection });
  }
}
