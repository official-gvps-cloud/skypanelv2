import { config } from '../config/index.js';
import { query } from '../lib/database.js';
import { logActivity } from './activityLogger.js';
import { EnhanceApiError, EnhanceService, invalidateEnhanceCredentialsCache } from './enhanceService.js';
import { getPlatformSetting } from './platformSettingsService.js';
import { encryptSecret } from '../lib/crypto.js';

export interface EnhanceStatus {
  hardEnabled: boolean;
  envConfigured: boolean;
  missingEnv: string[];
  dbConfigured: boolean;
  runtimeEnabled: boolean;
  effectiveEnabled: boolean;
  lastHealthCheckAt: string | null;
  lastHealthStatus: string | null;
  lastHealthMessage: string | null;
}

export interface EnhanceCredentialsInfo {
  apiUrl: string | null;
  apiKeySet: boolean;
  source: 'database' | 'environment' | 'none';
}

export class EnhanceToggleService {
  static async getStatus(): Promise<EnhanceStatus> {
    const hardEnabled = config.ENHANCE_ENABLED;
    const missingEnv = this.getMissingEnvVars();
    const envConfigured = missingEnv.length === 0;
    const credentials = await this.getCredentialsInfo();
    const dbConfigured = credentials.source === 'database' && credentials.apiKeySet && Boolean(credentials.apiUrl);

    const runtimeResult = await query(
      `SELECT enabled, last_health_check_at, last_health_status, last_health_message
       FROM platform_integrations WHERE slug = 'enhance'`
    );

    const runtimeRow = runtimeResult.rows[0];
    const runtimeEnabled = runtimeRow?.enabled === true;

    return {
      hardEnabled,
      envConfigured,
      missingEnv,
      dbConfigured,
      runtimeEnabled,
      effectiveEnabled: hardEnabled && (envConfigured || dbConfigured) && runtimeEnabled,
      lastHealthCheckAt: runtimeRow?.last_health_check_at ?? null,
      lastHealthStatus: runtimeRow?.last_health_status ?? null,
      lastHealthMessage: runtimeRow?.last_health_message ?? null,
    };
  }

  static async isEffectivelyEnabled(): Promise<boolean> {
    const status = await this.getStatus();
    return status.effectiveEnabled;
  }

  /**
   * Admin-editable Enhance base URL / API key (platform_settings key
   * 'enhance_credentials'). Env vars remain the initial seed/fallback —
   * never overwritten, only shadowed once a DB row exists.
   */
  static async getCredentialsInfo(): Promise<EnhanceCredentialsInfo> {
    const setting = await getPlatformSetting('enhance_credentials');
    const dbApiUrl = typeof setting?.apiUrl === 'string' ? (setting.apiUrl as string).trim() : '';
    const dbApiKeySet = typeof setting?.apiKeyEncrypted === 'string' && (setting.apiKeyEncrypted as string).trim().length > 0;

    if (dbApiUrl || dbApiKeySet) {
      return {
        apiUrl: dbApiUrl || config.ENHANCE_API_URL || null,
        apiKeySet: dbApiKeySet || Boolean(config.ENHANCE_API_KEY),
        source: 'database',
      };
    }
    if (config.ENHANCE_API_URL || config.ENHANCE_API_KEY) {
      return { apiUrl: config.ENHANCE_API_URL || null, apiKeySet: Boolean(config.ENHANCE_API_KEY), source: 'environment' };
    }
    return { apiUrl: null, apiKeySet: false, source: 'none' };
  }

  static async setCredentials(input: { apiUrl?: string; apiKey?: string }, actorUserId: string): Promise<EnhanceCredentialsInfo> {
    const existing = (await getPlatformSetting('enhance_credentials')) || {};
    const next: Record<string, unknown> = { ...existing };
    let apiUrlChanged = false;
    let apiKeyChanged = false;

    if (typeof input.apiUrl === 'string') {
      next.apiUrl = input.apiUrl.trim();
      apiUrlChanged = true;
    }
    if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
      next.apiKeyEncrypted = encryptSecret(input.apiKey.trim(), 'provider');
      apiKeyChanged = true;
    }
    next.updatedAt = new Date().toISOString();

    await query(
      `INSERT INTO platform_settings (key, value)
       VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()`,
      ['enhance_credentials', JSON.stringify(next)]
    );

    invalidateEnhanceCredentialsCache();

    await logActivity({
      userId: actorUserId,
      eventType: 'enhance.credentials.update',
      entityType: 'platform_integration',
      entityId: 'enhance',
      message: 'Updated Enhance API credentials',
      status: 'success',
      metadata: { apiUrlChanged, apiKeyChanged },
    });

    return this.getCredentialsInfo();
  }

  static async setRuntimeEnabled(enabled: boolean, actorUserId: string): Promise<void> {
    const hardEnabled = config.ENHANCE_ENABLED;
    const missingEnv = this.getMissingEnvVars();
    const envConfigured = missingEnv.length === 0;
    const credentials = await this.getCredentialsInfo();
    const dbConfigured = credentials.source === 'database' && credentials.apiKeySet && Boolean(credentials.apiUrl);

    if (enabled && !hardEnabled) {
      throw new Error('Cannot enable Enhance when ENHANCE_ENABLED hard gate is false');
    }
    if (enabled && !envConfigured && !dbConfigured) {
      throw new Error(`Cannot enable Enhance: missing env vars (${missingEnv.join(', ')}) and no admin-configured credentials`);
    }

    await query(
      `UPDATE platform_integrations
       SET enabled = $1, updated_at = now()
       WHERE slug = 'enhance'`,
      [enabled]
    );

    await logActivity({
      userId: actorUserId,
      eventType: 'enhance.runtime_toggle',
      entityType: 'platform_integration',
      entityId: 'enhance',
      message: `Enhance runtime toggle set to ${enabled}`,
      status: 'success',
      metadata: { enabled, hardEnabled, envConfigured },
    });
  }

  static async runHealthCheck(actorUserId: string): Promise<{ success: boolean; message: string }> {
    const hardEnabled = config.ENHANCE_ENABLED;

    if (!hardEnabled) {
      await this.persistHealthCheck('disabled', 'Hard gate (ENHANCE_ENABLED) is false');
      return { success: false, message: 'Hard gate is false' };
    }

    // ENHANCE_MASTER_ORG_ID stays env-only (not part of admin-editable credentials);
    // apiUrl/apiKey may now come from either env or the DB override.
    if (!config.ENHANCE_MASTER_ORG_ID) {
      const msg = 'Missing env var: ENHANCE_MASTER_ORG_ID';
      await this.persistHealthCheck('error', msg);
      return { success: false, message: msg };
    }

    const credentials = await this.getCredentialsInfo();
    if (!credentials.apiUrl || !credentials.apiKeySet) {
      const msg = 'Missing Enhance API URL/key (set via env vars or the admin credentials form)';
      await this.persistHealthCheck('error', msg);
      return { success: false, message: msg };
    }

    try {
      await EnhanceService.getOrg(config.ENHANCE_MASTER_ORG_ID);

      await this.persistHealthCheck('healthy', 'API connectivity confirmed');
      await logActivity({
        userId: actorUserId,
        eventType: 'enhance.health_check',
        entityType: 'platform_integration',
        entityId: 'enhance',
        message: 'Enhance health check passed',
        status: 'success',
      });
      return { success: true, message: 'API connectivity confirmed' };
    } catch (error: any) {
      const status = error instanceof EnhanceApiError ? error.statusCode : undefined;
      const msg = status ? `API returned ${status}` : (error?.message || 'Unknown error during health check');
      await this.persistHealthCheck('error', msg);
      await logActivity({
        userId: actorUserId,
        eventType: 'enhance.health_check',
        entityType: 'platform_integration',
        entityId: 'enhance',
        message: `Enhance health check failed: ${msg}`,
        status: 'error',
      });
      return { success: false, message: msg };
    }
  }

  static async invalidateCache(): Promise<void> {
    // No-op: config reads are dynamic via Proxy, and DB reads are fresh per call.
  }

  private static getMissingEnvVars(): string[] {
    const missing: string[] = [];
    if (!config.ENHANCE_API_URL) missing.push('ENHANCE_API_URL');
    if (!config.ENHANCE_MASTER_ORG_ID) missing.push('ENHANCE_MASTER_ORG_ID');
    if (!config.ENHANCE_API_KEY) missing.push('ENHANCE_API_KEY');
    return missing;
  }

  private static async persistHealthCheck(status: string, message: string): Promise<void> {
    await query(
      `UPDATE platform_integrations
       SET last_health_check_at = now(),
           last_health_status = $1,
           last_health_message = $2
       WHERE slug = 'enhance'`,
      [status, message]
    );
  }
}
