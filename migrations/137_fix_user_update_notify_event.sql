-- Migration 137: Fix the user.update / user_update drift in notify_new_activity()
--
-- Migration 136 carried forward an IN-list entry of 'user_update' (underscore).
-- No emitter has ever written that string: the only admin user-update emitter is
-- api/routes/admin/users.ts (PUT /api/admin/users/:id), which calls logActivity()
-- with eventType "user.update" (dot). A `git log -S` pickaxe over api/routes
-- finds no commit that ever emitted the underscore form, so the entry has been
-- dead since it was introduced and admin user edits have never reached the SSE
-- notification stream or the Discord/Slack webhook dispatchers.
--
-- This migration REPLACES 'user_update' with 'user.update' rather than keeping
-- both: there are no historical activity_logs rows with the underscore form to
-- preserve, and pg_notify only ever fires on INSERT (never retroactively), so a
-- dead entry has no value. Every other entry in the list is unchanged.
--
-- Note: api/services/activityLogger.ts (ensureActivityLogsTable) issues the
-- same CREATE OR REPLACE at boot, so the two definitions must stay identical.
-- This file exists so a database that is provisioned from migrations alone ends
-- up with the current filter, and so the change is auditable in migration
-- history. Re-running is a no-op (CREATE OR REPLACE / DROP TRIGGER IF EXISTS).
--
-- Append-only: migration 136 is left untouched (the runner validates SHA256
-- checksums and silently skips files whose checksum changed).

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
    'volume.created', 'volume.attached', 'volume.detached', 'volume.resized', 'volume.deleted',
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
    'platform_availability.update', 'platform_settings.update', 'theme_update',
    'fraud_check.override', 'fraud.escalation_auto_block',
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
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS activity_notify_trigger ON activity_logs;
CREATE TRIGGER activity_notify_trigger
  AFTER INSERT ON activity_logs
  FOR EACH ROW
  EXECUTE FUNCTION notify_new_activity();

COMMENT ON FUNCTION notify_new_activity() IS
  'Emits pg_notify(''new_activity'') for the allowlisted activity_logs event types that feed the SSE stream and the Discord/Slack webhook dispatchers. Keep the IN-list in sync with ensureActivityLogsTable() in api/services/activityLogger.ts.';
