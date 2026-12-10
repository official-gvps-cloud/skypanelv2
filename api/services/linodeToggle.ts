import { query } from '../lib/database.js';
import { resolveActiveProviderToken } from '../lib/providerTokens.js';
import { logActivity } from './activityLogger.js';

export interface LinodeIntegrationStatus {
  hardEnabled: boolean;
  envConfigured: boolean;
  missingEnv: string[];
  runtimeEnabled: boolean;
  effectiveEnabled: boolean;
}

export class LinodeToggleService {
  static async getStatus(): Promise<LinodeIntegrationStatus> {
    const hardEnabled = await this.hasActiveProvider();
    const missingEnv = hardEnabled ? [] : [this.missingRequirement];
    const envConfigured = missingEnv.length === 0;

    await this.ensureLinodeIntegrationRow();

    const runtimeResult = await query(
      `SELECT enabled FROM platform_integrations WHERE slug = 'linode'`,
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
    const missingEnv = hardEnabled ? [] : [this.missingRequirement];
    const envConfigured = missingEnv.length === 0;

    if (enabled && !hardEnabled) {
      throw new Error(
        `Cannot enable VPS/Linode: ${this.missingRequirement} is not configured (add one at /admin/compute/providers)`,
      );
    }
    if (enabled && !envConfigured) {
      throw new Error(`Cannot enable VPS/Linode: missing configuration: ${missingEnv.join(', ')}`);
    }

    await this.ensureLinodeIntegrationRow();

    const updateResult = await query(
      `UPDATE platform_integrations
       SET enabled = $1, updated_at = now()
       WHERE slug = 'linode'`,
      [enabled],
    );

    if (updateResult.rowCount !== 1) {
      throw new Error(
        `VPS runtime toggle update affected ${updateResult.rowCount ?? 0} row(s); expected 1`,
      );
    }

    // Whitelabel: use the admin-set provider name (same source as every other
    // VPS activity message — see api/routes/vps/instances.ts resize/boot/etc.),
    // falling back to "Cloud Provider" when the row is missing.
    const providerRow = await query(
      `SELECT name FROM service_providers WHERE type = 'linode' LIMIT 1`,
    );
    const providerName = providerRow.rows[0]?.name || 'Cloud Provider';

    await logActivity({
      userId: actorUserId,
      eventType: 'vps.runtime_toggle',
      entityType: 'platform_integration',
      entityId: 'linode',
      message: `${providerName}/VPS runtime toggle set to ${enabled}`,
      status: 'success',
      metadata: { enabled, hardEnabled, envConfigured },
    });
  }

  /** The Linode credential lives in service_providers, not the environment. */
  private static readonly missingRequirement = 'Active Linode provider';

  private static async hasActiveProvider(): Promise<boolean> {
    return Boolean((await resolveActiveProviderToken('linode'))?.token);
  }

  /** Matches migration 072; safe to run repeatedly (ON CONFLICT DO NOTHING). */
  private static async ensureLinodeIntegrationRow(): Promise<void> {
    await query(
      `INSERT INTO platform_integrations (slug, display_name, description, enabled, env_required)
       VALUES (
         'linode',
         'VPS / Linode Compute',
         'Linode-backed virtual private servers: provisioning, power, networking, and SSH access.',
         true,
         ARRAY[]::text[]
       )
       ON CONFLICT (slug) DO NOTHING`,
    );
  }
}
