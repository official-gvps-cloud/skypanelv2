-- Migration 139: Notify activity events for reserved IP lifecycle
-- Mirrors api/services/activityLogger.ts ensureActivityLogsTable notify filter.
-- Append-only; CREATE OR REPLACE is idempotent.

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
    'ip.reserved', 'ip.assigned', 'ip.unassigned', 'ip.released',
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
