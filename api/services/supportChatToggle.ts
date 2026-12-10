import { config } from '../config/index.js';
import { query } from '../lib/database.js';
import { logActivity } from './activityLogger.js';

export interface SupportChatIntegrationStatus {
  hardEnabled: boolean;
  envConfigured: boolean;
  missingEnv: string[];
  runtimeEnabled: boolean;
  effectiveEnabled: boolean;
}

/**
 * Admin-managed runtime toggle for the AI support chat widget.
 *
 * Mirrors LinodeToggleService/EnhanceToggleService: the "hard gate" is the
 * presence of the Z.AI credentials (ZAI_API_KEY / ZAI_API_URL / ZAI_MODEL),
 * and the runtime on/off switch lives in the `platform_integrations` row
 * (slug='support_chat'), flipped from /admin#feature-toggles. This replaces
 * the former SUPPORT_CHAT_ENABLED env var kill-switch.
 */
export class SupportChatToggleService {
  /**
   * Admin status payload. Ensures the platform_integrations row exists so the
   * Product Availability panel self-heals if migration 135 has not run yet.
   * Not for public hot paths — those use isEffectivelyEnabled() (SELECT only).
   */
  static async getStatus(): Promise<SupportChatIntegrationStatus> {
    const missingEnv = this.getMissingEnvVars();
    const envConfigured = missingEnv.length === 0;
    const hardEnabled = envConfigured;

    await this.ensureSupportChatIntegrationRow();

    const runtimeResult = await query(
      `SELECT enabled FROM platform_integrations WHERE slug = 'support_chat'`,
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

  /**
   * Public/hot-path enable check. SELECT only — never INSERT/UPDATE.
   * Missing row or incomplete Z.AI env → false (fail closed).
   */
  static async isEffectivelyEnabled(): Promise<boolean> {
    const missingEnv = this.getMissingEnvVars();
    if (missingEnv.length > 0) {
      return false;
    }

    const runtimeResult = await query(
      `SELECT enabled FROM platform_integrations WHERE slug = 'support_chat'`,
    );

    return runtimeResult.rows[0]?.enabled === true;
  }

  static async setRuntimeEnabled(enabled: boolean, actorUserId: string): Promise<void> {
    const missingEnv = this.getMissingEnvVars();
    const envConfigured = missingEnv.length === 0;

    if (enabled && !envConfigured) {
      throw new Error(`Cannot enable support chat: missing env vars: ${missingEnv.join(', ')}`);
    }

    await this.ensureSupportChatIntegrationRow();

    const updateResult = await query(
      `UPDATE platform_integrations
       SET enabled = $1, updated_at = now()
       WHERE slug = 'support_chat'`,
      [enabled],
    );

    if (updateResult.rowCount !== 1) {
      throw new Error(
        `Support chat runtime toggle update affected ${updateResult.rowCount ?? 0} row(s); expected 1`,
      );
    }

    await logActivity({
      userId: actorUserId,
      eventType: 'support_chat.runtime_toggle',
      entityType: 'platform_integration',
      entityId: 'support_chat',
      message: `AI support chat runtime toggle set to ${enabled}`,
      status: 'success',
      metadata: { enabled, envConfigured },
    });
  }

  private static getMissingEnvVars(): string[] {
    const missing: string[] = [];
    if (!config.ZAI_API_KEY?.trim()) missing.push('ZAI_API_KEY');
    if (!config.ZAI_API_URL?.trim()) missing.push('ZAI_API_URL');
    if (!config.ZAI_MODEL?.trim()) missing.push('ZAI_MODEL');
    return missing;
  }

  /** Matches migration 135; safe to run repeatedly (ON CONFLICT DO NOTHING). */
  private static async ensureSupportChatIntegrationRow(): Promise<void> {
    await query(
      `INSERT INTO platform_integrations (slug, display_name, description, enabled, env_required)
       VALUES (
         'support_chat',
         'AI Support Chat',
         'Z.AI-powered floating support assistant: answers product questions from docs/FAQ/pricing and can escalate to a ticket.',
         true,
         ARRAY['ZAI_API_KEY','ZAI_API_URL','ZAI_MODEL']::text[]
       )
       ON CONFLICT (slug) DO NOTHING`,
    );
  }
}
