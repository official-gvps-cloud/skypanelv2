-- Migration 141: Rebuild reserved IP schema for create-time primary IPv4 flow
--
-- Product model: reserve in a region → select as primary public IPv4 at VPS create.
-- No post-create assign/unassign. vps_instance_id links at create; cleared on VPS
-- delete while the reservation (and billing) remain.
--
-- Confirmed empty customer inventory: DROP + recreate is safe. Does not edit or
-- remove migrations 138–140 or their schema_migrations rows.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Drop prior reserved-IP objects (children first)
-- ---------------------------------------------------------------------------
DROP TABLE IF EXISTS reserved_ip_billing CASCADE;
DROP TABLE IF EXISTS reserved_ips CASCADE;
DROP TABLE IF EXISTS reserved_ip_pricing CASCADE;
DROP INDEX IF EXISTS reserved_ips_provider_address_live_uidx;

-- ---------------------------------------------------------------------------
-- 2) Singleton pricing — customer monthly = base + markup; hourly = /730
-- ---------------------------------------------------------------------------
CREATE TABLE reserved_ip_pricing (
    id BOOLEAN PRIMARY KEY DEFAULT TRUE CONSTRAINT reserved_ip_pricing_single_row CHECK (id = TRUE),
    base_price_monthly   NUMERIC(10, 4) NOT NULL DEFAULT 5.0000
        CHECK (base_price_monthly >= 0),
    markup_price_monthly NUMERIC(10, 4) NOT NULL DEFAULT 1.0000
        CHECK (markup_price_monthly >= 0),
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    notes                TEXT,
    last_synced_at       TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE  reserved_ip_pricing IS 'Singleton row controlling reserved IPv4 pricing: base cost + markup per IP per month.';
COMMENT ON COLUMN reserved_ip_pricing.base_price_monthly   IS 'What the upstream provider charges the platform per reserved IP per month.';
COMMENT ON COLUMN reserved_ip_pricing.markup_price_monthly IS 'Profit margin added on top of base. Customer rate = base + markup.';
COMMENT ON COLUMN reserved_ip_pricing.last_synced_at       IS 'When base_price_monthly was last pulled from upstream reserved IP types.';

INSERT INTO reserved_ip_pricing (id, base_price_monthly, markup_price_monthly, is_active, notes)
VALUES (TRUE, 5.0000, 1.0000, TRUE,
        'Default: upstream base ~$5/mo + $1/mo markup. Sync base from provider; edit markup to adjust margin.');

DROP TRIGGER IF EXISTS reserved_ip_pricing_updated_at ON reserved_ip_pricing;
CREATE TRIGGER reserved_ip_pricing_updated_at
    BEFORE UPDATE ON reserved_ip_pricing
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ---------------------------------------------------------------------------
-- 3) Org-scoped reserved IP inventory (create-time VPS linkage)
-- ---------------------------------------------------------------------------
CREATE TABLE reserved_ips (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    address VARCHAR(45) NOT NULL,
    region VARCHAR(100) NOT NULL,
    provider VARCHAR(50) NOT NULL DEFAULT 'linode',
    -- Linked when chosen as primary public IPv4 at VPS create; cleared on VPS delete.
    vps_instance_id UUID REFERENCES vps_instances(id) ON DELETE SET NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'releasing', 'released', 'suspended')),
    hourly_price NUMERIC(10, 8) NOT NULL DEFAULT 0,
    last_billed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Live holds only — soft-released rows must not block re-reserve of the same address.
CREATE UNIQUE INDEX reserved_ips_provider_address_live_uidx
    ON reserved_ips (provider, address)
    WHERE status IN ('active', 'releasing', 'suspended');

CREATE INDEX idx_reserved_ips_organization_id ON reserved_ips(organization_id);
CREATE INDEX idx_reserved_ips_region ON reserved_ips(region);
CREATE INDEX idx_reserved_ips_vps_instance_id ON reserved_ips(vps_instance_id);
CREATE INDEX idx_reserved_ips_status ON reserved_ips(status);
CREATE INDEX idx_reserved_ips_last_billed_at ON reserved_ips(last_billed_at);
CREATE INDEX idx_reserved_ips_active_billing
    ON reserved_ips(status, last_billed_at)
    WHERE status = 'active';

COMMENT ON TABLE reserved_ips IS 'Customer-owned reserved public IPv4 addresses; billed hourly while status=active. Selected as primary IPv4 at VPS create.';
COMMENT ON COLUMN reserved_ips.vps_instance_id IS 'VPS that selected this IP as primary public IPv4 at create; NULL = available for a future create; cleared on VPS delete (reservation retained).';
COMMENT ON COLUMN reserved_ips.last_billed_at IS 'Hourly billing cursor; NULL means bill from created_at on first run.';

DROP TRIGGER IF EXISTS reserved_ips_updated_at ON reserved_ips;
CREATE TRIGGER reserved_ips_updated_at
    BEFORE UPDATE ON reserved_ips
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ---------------------------------------------------------------------------
-- 4) Billing ledger
-- ---------------------------------------------------------------------------
CREATE TABLE reserved_ip_billing (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reserved_ip_id UUID NOT NULL REFERENCES reserved_ips(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    hourly_rate NUMERIC(10, 8) NOT NULL,
    hours_billed NUMERIC(10, 4) NOT NULL DEFAULT 1,
    total_amount NUMERIC(10, 6) NOT NULL,
    billing_period_start TIMESTAMPTZ NOT NULL,
    billing_period_end TIMESTAMPTZ NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'billed'
        CHECK (status IN ('billed', 'failed')),
    payment_transaction_id UUID,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_reserved_ip_billing_ip_id ON reserved_ip_billing(reserved_ip_id);
CREATE INDEX idx_reserved_ip_billing_organization_id ON reserved_ip_billing(organization_id);
CREATE INDEX idx_reserved_ip_billing_period ON reserved_ip_billing(billing_period_start, billing_period_end);
CREATE INDEX idx_reserved_ip_billing_status ON reserved_ip_billing(status);
CREATE INDEX idx_reserved_ip_billing_payment_txn ON reserved_ip_billing(payment_transaction_id)
    WHERE payment_transaction_id IS NOT NULL;

COMMENT ON TABLE reserved_ip_billing IS 'Hourly billing records for reserved IPv4 addresses.';

-- ---------------------------------------------------------------------------
-- 5) Activity notify: create-time bind/unbind (replace assign/unassign)
-- ---------------------------------------------------------------------------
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

COMMIT;

SELECT 'reserved_ip_pricing' AS table_name, COUNT(*) AS row_count FROM reserved_ip_pricing;
SELECT 'reserved_ips' AS table_name, COUNT(*) AS row_count FROM reserved_ips;
SELECT 'reserved_ip_billing' AS table_name, COUNT(*) AS row_count FROM reserved_ip_billing;
