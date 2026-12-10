-- 161: Custom-domain DNS attempt tracking + notify allowlist for auto-remove.
--
-- Customers add a hostname; we check DNS immediately, then every 5 minutes,
-- up to 10 failures. After the 10th miss the row is deleted so they can
-- re-add (UNIQUE hostname is free; a new row starts at count 0).
-- Manual Verify shares the same 5-minute cooldown so the button cannot
-- hammer live DNS. HTTPS-pending (dns verified, ssl pending) is not
-- counted or auto-deleted.
--
-- Keep notify_new_activity() identical to ensureActivityLogsTable() in
-- api/services/activityLogger.ts.
--
-- Append-only. Do not edit 144/157.

ALTER TABLE platform_app_domains
  ADD COLUMN IF NOT EXISTS dns_check_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE platform_app_domains
  ADD COLUMN IF NOT EXISTS dns_last_checked_at TIMESTAMPTZ;

COMMENT ON COLUMN platform_app_domains.dns_check_count IS
  'Failed live DNS checks for this custom hostname. Success does not increment. At 10 the control plane deletes the row.';

COMMENT ON COLUMN platform_app_domains.dns_last_checked_at IS
  'When the last live DNS check ran (success or failure). Manual Verify is 429 while this is newer than 5 minutes.';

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
