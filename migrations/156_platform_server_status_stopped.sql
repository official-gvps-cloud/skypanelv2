-- 156: App Platform customer power-off status + hidden-VPS region + notify events.
--
-- Customer Power Off must not reuse `suspended` (that is admin / missed-renewal;
-- a successful renewal auto-boots suspended hosts). `stopped` is the customer
-- pause. Heartbeat/hello must not clobber it except hello promoting stopped → ready.
--
-- Hidden vps_instances rows created at provision never stored configuration.region,
-- so volume attach could not pre-check same-region. Backfill from platform_servers.
--
-- notify_new_activity() IN-list gains platform.server.boot / .shutdown / .reboot.
-- Keep this CREATE OR REPLACE identical to ensureActivityLogsTable() in
-- api/services/activityLogger.ts. Re-run is a no-op.
--
-- Append-only. Do not edit 144.

ALTER TYPE platform_server_status ADD VALUE IF NOT EXISTS 'stopped';

UPDATE vps_instances vi
SET configuration = jsonb_set(
  COALESCE(vi.configuration, '{}'::jsonb),
  '{region}',
  to_jsonb(ps.region)
)
FROM platform_servers ps
WHERE ps.vps_instance_id = vi.id
  AND ps.region IS NOT NULL
  AND ps.region <> ''
  AND COALESCE(vi.configuration->>'region', '') = '';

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
    'platform.app.deploy_succeeded', 'platform.app.deploy_failed',
    'platform.stack.installed', 'platform.stack.install_failed',
    'platform.server.boot', 'platform.server.shutdown', 'platform.server.reboot',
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
