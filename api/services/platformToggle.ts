import { query } from '../lib/database.js';
import { resolveActiveProviderToken } from '../lib/providerTokens.js';
import { logActivity } from './activityLogger.js';
import { resolveRdnsBaseDomain } from '../lib/rdnsHostname.js';

export interface PlatformIntegrationStatus {
  hardEnabled: boolean;
  envConfigured: boolean;
  missingEnv: string[];
  runtimeEnabled: boolean;
  effectiveEnabled: boolean;
}

export class PlatformToggleService {
  static async getStatus(): Promise<PlatformIntegrationStatus> {
    const hardEnabled = await this.hasActiveProvider();
    const missingEnv = await this.getMissingConfig();
    const envConfigured = missingEnv.length === 0;

    await this.ensureIntegrationRow();

    const runtimeResult = await query(
      `SELECT enabled FROM platform_integrations WHERE slug = 'app_platform'`,
    );

    const runtimeRow = runtimeResult.rows[0];
    const runtimeEnabled = runtimeRow?.enabled === true;

    return {
      hardEnabled,
      envConfigured,
      missingEnv,
      runtimeEnabled,
      effectiveEnabled: hardEnabled && envConfigured && runtimeEnabled,
    };
  }

  static async isEffectivelyEnabled(): Promise<boolean> {
    const status = await this.getStatus();
    return status.effectiveEnabled;
  }

  static async setRuntimeEnabled(enabled: boolean, actorUserId: string): Promise<void> {
    const hardEnabled = await this.hasActiveProvider();
    const missingEnv = await this.getMissingConfig();
    const envConfigured = missingEnv.length === 0;

    if (enabled && !hardEnabled) {
      throw new Error(
        'Cannot enable App Platform: no active Linode provider is configured (add one at /admin/compute/providers)',
      );
    }
    if (enabled && !envConfigured) {
      throw new Error(`Cannot enable App Platform: ${missingEnv.join(', ')}`);
    }

    await this.ensureIntegrationRow();

    const updateResult = await query(
      `UPDATE platform_integrations
       SET enabled = $1, updated_at = now()
       WHERE slug = 'app_platform'`,
      [enabled],
    );

    if (updateResult.rowCount !== 1) {
      throw new Error(
        `App Platform runtime toggle update affected ${updateResult.rowCount ?? 0} row(s); expected 1`,
      );
    }

    await logActivity({
      userId: actorUserId,
      eventType: 'platform.runtime_toggle',
      entityType: 'platform_integration',
      entityId: 'app_platform',
      message: `App Platform runtime toggle set to ${enabled}`,
      status: 'success',
      metadata: { enabled, hardEnabled, envConfigured },
    });
  }

  private static async hasActiveProvider(): Promise<boolean> {
    return Boolean((await resolveActiveProviderToken('linode'))?.token);
  }

  private static async getMissingConfig(): Promise<string[]> {
    const missing: string[] = [];
    if (!(await resolveActiveProviderToken('linode'))?.token) {
      missing.push('Active Linode provider (/admin/compute/providers)');
    }
    if (!(await resolveRdnsBaseDomain())) missing.push('rDNS zone');
    return missing;
  }

  private static async ensureIntegrationRow(): Promise<void> {
    await query(
      `INSERT INTO platform_integrations (slug, display_name, description, enabled, env_required)
       VALUES (
         'app_platform',
         'App Platform',
         'Dedicated Linode app servers with Docker deploys, GitHub git deploys, and a template store.',
         false,
         ARRAY['RDNS_BASE_DOMAIN']::text[]
       )
       ON CONFLICT (slug) DO NOTHING`,
    );
  }
}
