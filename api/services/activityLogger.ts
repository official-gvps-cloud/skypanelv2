import { Request } from "express";
import { query } from "../lib/database.js";
import { getIP } from "../lib/ipDetection.js";
import { ValidationPatterns } from "../lib/validation.js";
import { sendActivityNotificationEmail } from "./activityEmailService.js";

export interface ActivityPayload {
  userId: string;
  organizationId?: string | null;
  eventType: string;
  entityType: string;
  entityId?: string | null;
  message?: string | null;
  status?: "success" | "warning" | "error" | "info";
  metadata?: any;
  suppressNotification?: boolean;
  /**
   * Explicit IP/user-agent to record, used only when no `req` is passed to
   * logActivity (e.g. authService.register(), which logs from inside a
   * service method that never receives the Express Request). When `req` is
   * passed it always wins — these are a fallback only.
   */
  ip?: string | null;
  userAgent?: string | null;
}

export interface RateLimitEventPayload {
  userId?: string;
  organizationId?: string | null;
  endpoint: string;
  userType: "anonymous" | "authenticated" | "admin";
  limit: number;
  windowMs: number;
  currentCount: number;
  resetTime: number;
  clientIP: string;
  userAgent?: string;
}

// Removed local getIp function - now using unified IP detection service

let ensurePromise: Promise<void> | null = null;

export const ensureActivityLogsTable = async (): Promise<void> => {
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    try {
      await query('CREATE EXTENSION IF NOT EXISTS "pgcrypto"');
    } catch (err: any) {
      // Non-critical: some providers restrict extension creation; continue if that happens.
      if (err?.code !== "42501") {
        console.warn("Activity logs extension check failed:", err);
      }
    }

    await query(`
      CREATE TABLE IF NOT EXISTS activity_logs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL,
        organization_id UUID,
        event_type VARCHAR(100) NOT NULL,
        entity_type VARCHAR(100) NOT NULL,
        entity_id VARCHAR(255),
        message TEXT,
        status VARCHAR(50) DEFAULT 'info' CHECK (status IN ('success', 'warning', 'error', 'info')),
        ip_address VARCHAR(64),
        user_agent TEXT,
        metadata JSONB DEFAULT '{}'::jsonb,
        is_read BOOLEAN DEFAULT FALSE,
        read_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    await query(
      "ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT FALSE",
    );
    await query(
      "ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ",
    );

    const indexStatements = [
      "CREATE INDEX IF NOT EXISTS idx_activity_logs_user_id ON activity_logs(user_id)",
      "CREATE INDEX IF NOT EXISTS idx_activity_logs_org_id ON activity_logs(organization_id)",
      "CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs(created_at)",
      "CREATE INDEX IF NOT EXISTS idx_activity_logs_event_type ON activity_logs(event_type)",
    ];

    for (const stmt of indexStatements) {
      await query(stmt);
    }

    try {
      await query(`
        CREATE OR REPLACE FUNCTION notify_new_activity()
        RETURNS TRIGGER AS $$
        BEGIN
          IF NEW.event_type IN (
            'vps.create', 'vps.boot', 'vps.shutdown', 'vps.reboot', 'vps.delete', 'vps.resize',
            'vps.backups.enable', 'vps.backups.disable', 'vps.backups.schedule',
            'vps.backups.snapshot', 'vps.backups.restore',
            'vps.firewall.attach', 'vps.firewall.detach',
            'vps.network.rdns', 'vps.hostname.update',
            'vps.rescue_started', 'vps.rescue_exited',
            'vps.rebuild', 'vps.suspended', 'vps.resumed',
            'service.request.created', 'service.request.approved', 'service.request.rejected', 'service.request.completed',
            'volume.created', 'volume.attached', 'volume.detached', 'volume.resized', 'volume.deleted',
            'ip.reserved', 'ip.bound', 'ip.unbound', 'ip.released',
            'auth.register', 'auth.login', 'auth.password_change', 'auth.2fa.enabled', 'auth.2fa.disabled', 'fraud.blocked',
            'auth.session_revoked',
            'api_key.create', 'api_key.revoke',
            'ticket_reply',
            'user.update',
            'impersonation_target', 'impersonation_ended',
            'billing.payment.completed', 'billing.payment.failed', 'billing.payment.cancelled', 'billing.refund.completed',
            'billing.dispute.opened', 'billing.dispute.updated',
            'hosting.purchase.completed', 'hosting.cancel.completed',
            'hosting.admin.suspend', 'hosting.admin.unsuspend',
            'hosting.admin.sync_status', 'hosting.admin.mark_canceled',
            'platform.server.created', 'platform.server.ready', 'platform.app.deployed', 'platform.domain.added',
            'platform.runtime_toggle', 'platform.server.cancelled', 'platform.server.renewal_failed',
            'platform.server.destroyed', 'platform.server.provision_refunded', 'platform.server.rdns', 'platform.app.created',
            'platform.github.connected', 'platform.github.disconnected',
            'platform.wallet.funded', 'platform.wallet.withdrawn',
            'platform.app.deploy_succeeded', 'platform.app.deploy_failed', 'platform.job.cancelled',
            'platform.stack.installed', 'platform.stack.install_failed',
            'platform.server.boot', 'platform.server.shutdown', 'platform.server.reboot',
            'platform.server.resize', 'platform.server.resize_scheduled',
            'platform.server.backups_enable', 'platform.server.backups_disable', 'platform.server.backups_schedule',
            'platform.server.backups_snapshot', 'platform.server.backups_restore',
            'platform.domain.verified', 'platform.domain.removed',
            'platform_availability.update', 'platform_settings.update', 'theme_update',
            'fraud_check.override', 'fraud.escalation_auto_block',
            'fraud.ip_decision_upsert', 'fraud.ip_decision_delete',
            'organization.banned', 'organization.suspended',
            'rate_limit.threshold_alert',
            'security.scan.detected', 'security.scan.recheck', 'security.scan.approved', 'security.scan.blocked',
            'security.firewall.blocked', 'security.firewall.allowed', 'security.firewall.removed',
            'security.waf.pattern_updated', 'security.waf.template_updated', 'security.waf.rule_disabled'
          ) THEN
            PERFORM pg_notify(
              'new_activity',
              json_build_object(
                'id', NEW.id,
                'user_id', NEW.user_id,
                'organization_id', NEW.organization_id,
                'event_type', NEW.event_type,
                'entity_type', NEW.entity_type,
                'entity_id', NEW.entity_id,
                'message', NEW.message,
                'status', NEW.status,
                'created_at', NEW.created_at,
                'is_read', NEW.is_read
              )::text
            );
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
      `);
      await query(
        "DROP TRIGGER IF EXISTS activity_notify_trigger ON activity_logs",
      );
      await query(`
        CREATE TRIGGER activity_notify_trigger
        AFTER INSERT ON activity_logs
        FOR EACH ROW
        EXECUTE FUNCTION notify_new_activity()
      `);
    } catch (err) {
      console.warn("Activity notification trigger setup failed:", err);
    }
  })().catch((err) => {
    ensurePromise = null;
    throw err;
  });

  return ensurePromise;
};

export async function logActivity(
  payload: ActivityPayload,
  req?: Request,
): Promise<void> {
  try {
    const {
      userId,
      organizationId = null,
      eventType,
      entityType,
      entityId = null,
      message = null,
      status = "info",
      metadata = {},
      suppressNotification = false,
      ip: explicitIp,
      userAgent: explicitUa,
    } = payload;

    const ip = req ? getIP(req, { enableLogging: false }) : explicitIp ?? undefined;
    const ua = req?.headers["user-agent"] || explicitUa || undefined;
    const isRead = suppressNotification;
    const readAt = suppressNotification ? new Date().toISOString() : null;
    const normalizedUserId =
      userId && ValidationPatterns.uuid.test(userId) ? userId : null;
    const occurredAt = new Date().toISOString();

    await ensureActivityLogsTable();

    await query(
      `INSERT INTO activity_logs (user_id, organization_id, event_type, entity_type, entity_id, message, status, ip_address, user_agent, metadata, is_read, read_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        normalizedUserId,
        organizationId,
        eventType,
        entityType,
        entityId,
        message,
        status,
        ip,
        ua,
        metadata,
        isRead,
        readAt,
      ],
    );

    if (normalizedUserId && !suppressNotification) {
      void sendActivityNotificationEmail({
        userId: normalizedUserId,
        eventType,
        entityType,
        entityId,
        message,
        status,
        metadata,
        occurredAt,
      }).catch((error) => {
        console.warn("Activity notification email failed:", error);
      });
    }
  } catch (e) {
    // Non-blocking: do not throw, but log to server console
    console.warn("Activity log insert failed:", e);
  }
}

/**
 * Threshold-based rate-limit-spike alert — a single concrete check, not a
 * general alerting-rules subsystem. Fires "rate_limit.threshold_alert" (which
 * Discord webhooks can subscribe to) once per rolling window when the same
 * IP racks up RATE_LIMIT_ALERT_THRESHOLD+ exceeded violations.
 *
 * ponytail: unbounded Map keyed by IP, capped by opportunistic eviction (same
 * pattern as discordWebhookService's dedupe map) rather than a real LRU —
 * fine at current traffic; swap for an LRU/TTL cache if this ever shows up
 * as a memory concern under many distinct offending IPs per window.
 */
const RATE_LIMIT_ALERT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_ALERT_THRESHOLD = 20;
const ipViolationWindows = new Map<string, { count: number; windowStart: number; alerted: boolean }>();

function checkRateLimitAlertThreshold(clientIP: string): boolean {
  const now = Date.now();
  const entry = ipViolationWindows.get(clientIP);

  if (!entry || now - entry.windowStart >= RATE_LIMIT_ALERT_WINDOW_MS) {
    ipViolationWindows.set(clientIP, { count: 1, windowStart: now, alerted: false });
  } else {
    entry.count += 1;
  }

  if (ipViolationWindows.size > 500) {
    for (const [ip, e] of ipViolationWindows) {
      if (now - e.windowStart >= RATE_LIMIT_ALERT_WINDOW_MS) ipViolationWindows.delete(ip);
    }
  }

  const current = ipViolationWindows.get(clientIP)!;
  if (current.count >= RATE_LIMIT_ALERT_THRESHOLD && !current.alerted) {
    current.alerted = true;
    return true;
  }
  return false;
}

/**
 * Logs rate limiting events with detailed metadata for security monitoring
 */
export async function logRateLimitEvent(
  payload: RateLimitEventPayload,
  req: Request,
): Promise<void> {
  try {
    const {
      userId,
      organizationId = null,
      endpoint,
      userType,
      limit,
      windowMs,
      currentCount,
      resetTime,
      clientIP,
      userAgent,
    } = payload;

    // Create detailed metadata for rate limiting event
    const metadata = {
      endpoint,
      userType,
      limit,
      windowMs,
      currentCount,
      resetTime: new Date(resetTime).toISOString(),
      rateLimitKey: `${clientIP}:${userType}`,
      requestMethod: req.method,
      requestPath: req.path,
      requestQuery: req.query,
      violationType: currentCount > limit ? "exceeded" : "approaching",
    };

    // Determine message and status based on violation severity
    const isExceeded = currentCount > limit;
    const message = isExceeded
      ? `Rate limit exceeded for ${userType} user on ${endpoint} (${currentCount}/${limit} requests)`
      : `Rate limit approaching for ${userType} user on ${endpoint} (${currentCount}/${limit} requests)`;

    const status = isExceeded ? "warning" : "info";

    await ensureActivityLogsTable();

    // Log as security-relevant activity
    await query(
      `INSERT INTO activity_logs (user_id, organization_id, event_type, entity_type, entity_id, message, status, ip_address, user_agent, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        userId && ValidationPatterns.uuid.test(userId) ? userId : null,
        organizationId,
        "rate_limit_violation",
        "api_request",
        endpoint,
        message,
        status,
        clientIP,
        userAgent || req.headers["user-agent"],
        metadata,
      ],
    );

    // Single threshold-based alert: N+ exceeded violations from the same IP
    // within a rolling window. See checkRateLimitAlertThreshold() above.
    if (isExceeded && clientIP && checkRateLimitAlertThreshold(clientIP)) {
      const windowMinutes = RATE_LIMIT_ALERT_WINDOW_MS / 60000;
      await query(
        `INSERT INTO activity_logs (user_id, organization_id, event_type, entity_type, entity_id, message, status, ip_address, user_agent, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          null,
          organizationId,
          "rate_limit.threshold_alert",
          "security",
          clientIP,
          `IP ${clientIP} hit ${RATE_LIMIT_ALERT_THRESHOLD}+ rate-limit violations in ${windowMinutes} minutes`,
          "warning",
          clientIP,
          userAgent || req.headers["user-agent"],
          { ip: clientIP, thresholdCount: RATE_LIMIT_ALERT_THRESHOLD, windowMinutes },
        ],
      ).catch((err) => console.warn("Rate limit threshold alert insert failed:", err));
    }

    // Also log to console for immediate monitoring
    if (isExceeded) {
      console.warn("Rate Limit Exceeded:", {
        timestamp: new Date().toISOString(),
        clientIP,
        userId,
        userType,
        endpoint,
        limit,
        currentCount,
        userAgent: userAgent || req.headers["user-agent"],
      });
    }
  } catch (e) {
    // Non-blocking: do not throw, but log to server console
    console.warn("Rate limit activity log insert failed:", e);
  }
}

/**
 * Logs rate limiting configuration and startup events
 */
export async function logRateLimitConfig(config: any): Promise<void> {
  try {
    const metadata = {
      anonymousLimit: config.anonymousMaxRequests,
      authenticatedLimit: config.authenticatedMaxRequests,
      adminLimit: config.adminMaxRequests,
      windowMs: config.anonymousWindowMs,
      trustProxy: config.trustProxy,
      configSource: "environment_variables",
    };

    await ensureActivityLogsTable();

    await query(
      `INSERT INTO activity_logs (user_id, organization_id, event_type, entity_type, entity_id, message, status, ip_address, user_agent, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        null, // System event, no specific user
        null,
        "rate_limit_config",
        "system",
        "rate_limiter",
        "Rate limiting configuration loaded",
        "info",
        null,
        "system",
        metadata,
      ],
    );
  } catch (e) {
    console.warn("Rate limit config activity log insert failed:", e);
  }
}
