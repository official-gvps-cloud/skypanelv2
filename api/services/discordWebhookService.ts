/**
 * Discord webhook dispatcher
 *
 * Sends a Discord message when key business events occur (user registration,
 * login, 2FA changes, payments, VPS/hosting creation, support tickets, fraud
 * blocks). Admins configure destinations + which event types each receives via
 * the /api/admin/webhooks routes.
 *
 * Architecture: this service subscribes to the existing notificationService
 * EventEmitter, which emits one 'notification' event per activity_logs INSERT
 * that passes the notify_new_activity() PG trigger filter (see
 * api/services/activityLogger.ts). No second LISTEN connection is opened, and a
 * permanent listener has no effect on SSE delivery to browsers.
 *
 * Reliability: every delivery is fire-and-forget with a 5s timeout and a single
 * bounded retry that honors Discord's 429 Retry-After. Failures are logged by
 * webhook id/name only and can never propagate back into the
 * registration/payment/VPS flows that originated the event.
 *
 * Disabled in tests: start() is only called from api/server.ts inside the
 * STARTUP_SIDE_EFFECTS_ENABLED block, and notificationService itself does not
 * start under tests/setup.ts — so no listener is ever attached there.
 */
import { notificationService } from './notificationService.js';
import type { Notification } from './notificationService.js';
import { query } from '../lib/database.js';
import { decryptSecret } from '../lib/crypto.js';

export interface DiscordWebhookEventType {
  /** Raw activity_logs event_type the dispatcher matches against. */
  value: string;
  /** Friendly label shown in the admin UI. */
  label: string;
  /** Grouping used to organize the admin multi-select. */
  group: 'Users' | 'Billing' | 'Infrastructure' | 'Support' | 'Security';
}

/**
 * Catalog of event types an admin can subscribe a webhook to. Each `value` must
 * match an event_type emitted by notify_new_activity() exactly, so this list
 * stays in sync with the trigger IN-list in activityLogger.ts. Kept verbatim in
 * sync with SLACK_WEBHOOK_EVENT_TYPES.
 */
export const DISCORD_WEBHOOK_EVENT_TYPES: DiscordWebhookEventType[] = [
  // Users — account + credential lifecycle
  { value: 'auth.register', label: 'User registered', group: 'Users' },
  { value: 'auth.login', label: 'User login', group: 'Users' },
  { value: 'auth.password_change', label: 'Password changed', group: 'Users' },
  { value: 'auth.2fa.enabled', label: '2FA enabled', group: 'Users' },
  { value: 'auth.2fa.disabled', label: '2FA disabled', group: 'Users' },
  { value: 'user.update', label: 'User account updated by an admin', group: 'Users' },
  { value: 'api_key.create', label: 'API key created', group: 'Users' },
  { value: 'api_key.revoke', label: 'API key revoked', group: 'Users' },

  // Billing — payments, refunds, disputes
  { value: 'billing.payment.completed', label: 'Payment received', group: 'Billing' },
  { value: 'billing.payment.failed', label: 'Payment failed', group: 'Billing' },
  { value: 'billing.refund.completed', label: 'Refund completed', group: 'Billing' },
  { value: 'billing.dispute.opened', label: 'Payment dispute opened', group: 'Billing' },
  { value: 'billing.dispute.updated', label: 'Payment dispute updated', group: 'Billing' },

  // Infrastructure — VPS lifecycle
  { value: 'vps.create', label: 'VPS created', group: 'Infrastructure' },
  { value: 'vps.boot', label: 'VPS powered on', group: 'Infrastructure' },
  { value: 'vps.shutdown', label: 'VPS powered off', group: 'Infrastructure' },
  { value: 'vps.reboot', label: 'VPS rebooted', group: 'Infrastructure' },
  { value: 'vps.resize', label: 'VPS resized', group: 'Infrastructure' },
  { value: 'vps.rebuild', label: 'VPS rebuilt', group: 'Infrastructure' },
  { value: 'vps.delete', label: 'VPS deleted', group: 'Infrastructure' },
  { value: 'vps.suspended', label: 'VPS suspended (unpaid)', group: 'Infrastructure' },
  { value: 'vps.resumed', label: 'VPS resumed', group: 'Infrastructure' },

  // Infrastructure — VPS backups
  { value: 'vps.backups.enable', label: 'VPS backups enabled', group: 'Infrastructure' },
  { value: 'vps.backups.disable', label: 'VPS backups disabled', group: 'Infrastructure' },
  { value: 'vps.backups.schedule', label: 'VPS backup schedule changed', group: 'Infrastructure' },
  { value: 'vps.backups.snapshot', label: 'VPS snapshot taken', group: 'Infrastructure' },
  { value: 'vps.backups.restore', label: 'VPS backup restored', group: 'Infrastructure' },

  // Infrastructure — VPS networking / firewall / rescue
  { value: 'vps.firewall.attach', label: 'VPS firewall attached', group: 'Infrastructure' },
  { value: 'vps.firewall.detach', label: 'VPS firewall detached', group: 'Infrastructure' },
  { value: 'vps.network.rdns', label: 'VPS reverse DNS updated', group: 'Infrastructure' },
  { value: 'vps.hostname.update', label: 'VPS hostname updated', group: 'Infrastructure' },
  { value: 'vps.rescue_started', label: 'VPS entered rescue mode', group: 'Infrastructure' },
  { value: 'vps.rescue_exited', label: 'VPS exited rescue mode', group: 'Infrastructure' },

  // Infrastructure — block storage volumes
  { value: 'volume.created', label: 'Volume created', group: 'Infrastructure' },
  { value: 'volume.attached', label: 'Volume attached', group: 'Infrastructure' },
  { value: 'volume.detached', label: 'Volume detached', group: 'Infrastructure' },
  { value: 'volume.resized', label: 'Volume resized', group: 'Infrastructure' },
  { value: 'volume.deleted', label: 'Volume deleted', group: 'Infrastructure' },

  // Infrastructure — shared hosting
  { value: 'hosting.purchase.completed', label: 'Hosting plan purchased', group: 'Infrastructure' },
  { value: 'hosting.cancel.completed', label: 'Hosting plan cancelled', group: 'Infrastructure' },
  { value: 'hosting.admin.suspend', label: 'Hosting subscription suspended', group: 'Infrastructure' },
  { value: 'hosting.admin.unsuspend', label: 'Hosting subscription unsuspended', group: 'Infrastructure' },
  { value: 'hosting.admin.sync_status', label: 'Hosting status synced from Enhance', group: 'Infrastructure' },
  { value: 'hosting.admin.mark_canceled', label: 'Hosting subscription marked canceled', group: 'Infrastructure' },
  { value: 'service.request.created', label: 'Service request filed', group: 'Infrastructure' },
  { value: 'service.request.approved', label: 'Service request approved', group: 'Infrastructure' },
  { value: 'service.request.rejected', label: 'Service request rejected', group: 'Infrastructure' },
  { value: 'service.request.completed', label: 'Service request completed', group: 'Infrastructure' },

  // Infrastructure — platform configuration
  { value: 'platform_availability.update', label: 'Product availability changed', group: 'Infrastructure' },
  { value: 'platform_settings.update', label: 'Platform settings changed', group: 'Infrastructure' },
  { value: 'theme_update', label: 'Theme updated', group: 'Infrastructure' },

  // Infrastructure — App Platform
  { value: 'platform.server.created', label: 'App Platform server purchased', group: 'Infrastructure' },
  { value: 'platform.server.ready', label: 'App Platform agent ready', group: 'Infrastructure' },
  { value: 'platform.server.provision_refunded', label: 'App Platform unfulfilled purchase credited', group: 'Infrastructure' },
  { value: 'platform.server.renewal_failed', label: 'App Platform renewal failed', group: 'Infrastructure' },
  { value: 'platform.server.boot', label: 'App Platform server powered on', group: 'Infrastructure' },
  { value: 'platform.server.shutdown', label: 'App Platform server powered off', group: 'Infrastructure' },
  { value: 'platform.server.reboot', label: 'App Platform server rebooted', group: 'Infrastructure' },
  { value: 'platform.app.deploy_succeeded', label: 'App Platform deploy succeeded', group: 'Infrastructure' },
  { value: 'platform.app.deploy_failed', label: 'App Platform deploy failed', group: 'Infrastructure' },
  { value: 'platform.job.cancelled', label: 'App Platform job cancelled', group: 'Infrastructure' },
  { value: 'platform.stack.installed', label: 'App Platform server stack installed', group: 'Infrastructure' },
  { value: 'platform.stack.install_failed', label: 'App Platform server stack install failed', group: 'Infrastructure' },

  // Support
  { value: 'ticket_reply', label: 'Support ticket activity', group: 'Support' },

  // Security — fraud, abuse, admin access
  { value: 'fraud.blocked', label: 'User fraud-blocked', group: 'Security' },
  { value: 'fraud_check.override', label: 'Admin overrode a fraud check', group: 'Security' },
  { value: 'fraud.escalation_auto_block', label: 'Fraud escalation auto-block', group: 'Security' },
  { value: 'organization.banned', label: 'Organization banned', group: 'Security' },
  { value: 'organization.suspended', label: 'Organization suspended', group: 'Security' },
  { value: 'rate_limit.threshold_alert', label: 'Rate-limit violation spike', group: 'Security' },
  { value: 'auth.session_revoked', label: 'Session revoked', group: 'Security' },
  { value: 'impersonation_target', label: 'Admin started impersonating a user', group: 'Security' },
  { value: 'impersonation_ended', label: 'Admin impersonation ended', group: 'Security' },
  // Deliberately NOT listed (they pass the notify_new_activity() trigger but
  // have no emitter left in the codebase, so subscribing to them is a no-op):
  //   security.scan.detected / recheck / approved / blocked — emitter
  //     (attachmentScanService.ts) was deleted with the BitNinja integration.
  //   security.firewall.* / security.waf.* — never had an emitter.
  //   billing.payment.cancelled — only emitted for PayRam top-up expiry
  //     (zero-fill), not user-initiated cancels; surfaced via activity feed.
];

const EVENT_LABEL = new Map(
  DISCORD_WEBHOOK_EVENT_TYPES.map((e) => [e.value, e.label]),
);

const VALID_EVENT_VALUES = new Set(
  DISCORD_WEBHOOK_EVENT_TYPES.map((e) => e.value),
);

interface CachedWebhook {
  id: string;
  name: string;
  webhookUrl: string; // decrypted at load; never serialized back out
  eventTypes: string[];
}

const CACHE_TTL_MS = 30_000;
let cache: CachedWebhook[] | null = null;
let cacheExpiresAt = 0;
let listenerAttached = false;

// Dedupe recent (event_type, entity_id) pairs. Some events fan out to every
// admin as one activity_logs row each (e.g. a new support ticket), which would
// otherwise produce N identical Discord pings for a single occurrence.
const DEDUPE_TTL_MS = 10_000;
const recentFired = new Map<string, number>();

/** Normalize + validate an admin-supplied event_types array. */
export function normalizeEventTypes(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  for (const raw of input) {
    if (typeof raw === 'string' && VALID_EVENT_VALUES.has(raw) && !seen.has(raw)) {
      seen.add(raw);
    }
  }
  return Array.from(seen);
}

function safeDecrypt(encrypted: string): string {
  if (!encrypted) return '';
  try {
    return decryptSecret(encrypted, 'webhook');
  } catch (err) {
    console.warn('[discordWebhooks] failed to decrypt a webhook URL; skipping it.', err);
    return '';
  }
}

async function loadEnabledWebhooks(): Promise<CachedWebhook[]> {
  const result = await query(
    'SELECT id, name, webhook_url_enc, event_types FROM discord_webhooks WHERE enabled = TRUE',
  );
  return result.rows
    .map((row: any) => {
      const webhookUrl = safeDecrypt(row.webhook_url_enc);
      if (!webhookUrl) return null; // undecryptable — skip silently
      return {
        id: row.id,
        name: row.name,
        webhookUrl,
        eventTypes: Array.isArray(row.event_types) ? row.event_types : [],
      } as CachedWebhook;
    })
    .filter((w: CachedWebhook | null): w is CachedWebhook => w !== null);
}

async function getEnabledWebhooks(): Promise<CachedWebhook[]> {
  const now = Date.now();
  if (cache && now < cacheExpiresAt) return cache;
  try {
    cache = await loadEnabledWebhooks();
  } catch (err) {
    console.warn('[discordWebhooks] failed to load webhooks:', err);
    cache = cache ?? [];
  }
  cacheExpiresAt = now + CACHE_TTL_MS;
  return cache;
}

/** Invalidate the in-memory cache. Call after any admin CRUD mutation. */
export function invalidateWebhookCache(): void {
  cache = null;
  cacheExpiresAt = 0;
}

function colorForStatus(status?: string | null): number {
  switch (status) {
    case 'success':
      return 0x16a34a; // green
    case 'warning':
      return 0xeab308; // yellow
    case 'error':
      return 0xdc2626; // red
    default:
      return 0x2563eb; // blue (info)
  }
}

function buildEmbed(n: Notification): Record<string, unknown> {
  const label = EVENT_LABEL.get(n.event_type) ?? n.event_type;
  const fields: Record<string, unknown>[] = [
    { name: 'Event', value: `\`${n.event_type}\``, inline: true },
  ];
  if (n.status) {
    fields.push({ name: 'Status', value: n.status, inline: true });
  }

  const embed: Record<string, unknown> = {
    title: label,
    description: n.message || '*(no message)*',
    color: colorForStatus(n.status),
    fields,
    timestamp: n.created_at,
  };

  const footerParts: string[] = [];
  if (n.organization_id) footerParts.push(`org ${n.organization_id}`);
  if (n.user_id) footerParts.push(`user ${n.user_id}`);
  if (n.entity_id) footerParts.push(`${n.entity_type} ${n.entity_id}`);
  if (footerParts.length) {
    embed.footer = { text: footerParts.join(' · ') };
  }
  return embed;
}

const SEND_TIMEOUT_MS = 5000;
const MAX_RETRY_AFTER_MS = 10_000;

async function postToDiscord(
  url: string,
  body: unknown,
  allowRetry: boolean,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    // Discord rate limit: honor Retry-After with a single bounded retry.
    if (allowRetry && res.status === 429) {
      const retryAfterSec = Number(res.headers.get('Retry-After'));
      const retryAfterMs = Number.isFinite(retryAfterSec)
        ? Math.min(Math.max(retryAfterSec * 1000, 500), MAX_RETRY_AFTER_MS)
        : 1000;
      setTimeout(() => {
        void postToDiscord(url, body, false).catch((err) => {
          console.warn('[discordWebhooks] retry failed:', err?.message ?? err);
        });
      }, retryAfterMs);
      return;
    }

    if (!res.ok && res.status !== 204) {
      console.warn(`[discordWebhooks] non-OK response ${res.status} from Discord`);
    }
  } catch (err: any) {
    // Network/timeout/abort — fire-and-forget; never throw to the caller.
    console.warn('[discordWebhooks] send failed:', err?.message ?? err);
  } finally {
    clearTimeout(timer);
  }
}

async function deliver(webhook: CachedWebhook, embed: Record<string, unknown>): Promise<void> {
  try {
    await postToDiscord(webhook.webhookUrl, { embeds: [embed] }, true);
  } catch (err) {
    // postToDiscord swallows internally, but guard anyway.
    console.warn(
      `[discordWebhooks] delivery error for "${webhook.name}" (${webhook.id}):`,
      err,
    );
  }
}

async function handleNotification(n: Notification): Promise<void> {
  try {
    const webhooks = await getEnabledWebhooks();
    if (webhooks.length === 0) return;

    const matching = webhooks.filter((w) => w.eventTypes.includes(n.event_type));
    if (matching.length === 0) return;

    // Dedupe fanout: collapse repeated (event_type, entity_id) within a window.
    const dedupeKey = `${n.event_type}|${n.entity_id ?? ''}`;
    const now = Date.now();
    const last = recentFired.get(dedupeKey);
    if (last !== undefined && now - last < DEDUPE_TTL_MS) {
      return;
    }
    recentFired.set(dedupeKey, now);
    if (recentFired.size > 200) {
      // Opportunistic cleanup to bound memory on a busy instance.
      const cutoff = now - DEDUPE_TTL_MS;
      for (const [k, t] of recentFired) {
        if (t < cutoff) recentFired.delete(k);
      }
    }

    const embed = buildEmbed(n);
    await Promise.all(matching.map((w) => deliver(w, embed)));
  } catch (err) {
    console.warn('[discordWebhooks] handler error:', err);
  }
}

/**
 * Attach the permanent 'notification' listener. Idempotent. Called from
 * api/server.ts under STARTUP_SIDE_EFFECTS_ENABLED.
 */
export function startDiscordWebhookDispatcher(): void {
  if (listenerAttached) return;
  notificationService.on('notification', (n: Notification) => {
    void handleNotification(n);
  });
  listenerAttached = true;
  console.log('[discordWebhooks] dispatcher listening for notifications');
}
