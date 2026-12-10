-- Migration: 138_reserved_ip_pricing
-- Reserved public IPv4 product: global base+markup pricing (mirrors volume_pricing),
-- org-scoped reserved_ips rows with hourly billing cursor, and reserved_ip_billing ledger.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Singleton pricing config — customer monthly = base + markup; hourly = /730
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reserved_ip_pricing (
    id BOOLEAN PRIMARY KEY DEFAULT TRUE CONSTRAINT reserved_ip_pricing_single_row CHECK (id = TRUE),
    -- Upstream wholesale monthly cost per reserved IPv4 (≈ $5/mo / $0.0068/hr).
    base_price_monthly   NUMERIC(10, 4) NOT NULL DEFAULT 5.0000
        CHECK (base_price_monthly >= 0),
    -- Admin absolute-dollar markup on top of base (never overwritten by sync).
    markup_price_monthly NUMERIC(10, 4) NOT NULL DEFAULT 1.0000
        CHECK (markup_price_monthly >= 0),
    -- Master switch: when FALSE customer reserve UI/API is disabled.
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    notes                TEXT,
    last_synced_at       TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE  reserved_ip_pricing IS 'Singleton row controlling reserved IPv4 pricing: base cost + markup per IP per month.';
COMMENT ON COLUMN reserved_ip_pricing.base_price_monthly   IS 'What the upstream provider charges the platform per reserved IP per month.';
COMMENT ON COLUMN reserved_ip_pricing.markup_price_monthly IS 'Profit margin added on top of base. Customer rate = base + markup.';
COMMENT ON COLUMN reserved_ip_pricing.last_synced_at       IS 'When base_price_monthly was last pulled from upstream /networking/reserved/ips/types.';

INSERT INTO reserved_ip_pricing (id, base_price_monthly, markup_price_monthly, is_active, notes)
VALUES (TRUE, 5.0000, 1.0000, TRUE,
        'Default: upstream base ~$5/mo + $1/mo markup. Sync base from provider; edit markup to adjust margin.')
ON CONFLICT (id) DO NOTHING;

DROP TRIGGER IF EXISTS reserved_ip_pricing_updated_at ON reserved_ip_pricing;
CREATE TRIGGER reserved_ip_pricing_updated_at
    BEFORE UPDATE ON reserved_ip_pricing
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ---------------------------------------------------------------------------
-- 2) Org-scoped reserved IP inventory
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reserved_ips (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    address VARCHAR(45) NOT NULL,
    region VARCHAR(100) NOT NULL,
    provider VARCHAR(50) NOT NULL DEFAULT 'linode',
    -- Optional assignment to a VPS in the same region (cleared on unassign / VPS delete).
    vps_instance_id UUID REFERENCES vps_instances(id) ON DELETE SET NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'releasing', 'released', 'suspended')),
    hourly_price NUMERIC(10, 8) NOT NULL DEFAULT 0,
    last_billed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (provider, address)
);

CREATE INDEX IF NOT EXISTS idx_reserved_ips_organization_id ON reserved_ips(organization_id);
CREATE INDEX IF NOT EXISTS idx_reserved_ips_region ON reserved_ips(region);
CREATE INDEX IF NOT EXISTS idx_reserved_ips_vps_instance_id ON reserved_ips(vps_instance_id);
CREATE INDEX IF NOT EXISTS idx_reserved_ips_status ON reserved_ips(status);
CREATE INDEX IF NOT EXISTS idx_reserved_ips_last_billed_at ON reserved_ips(last_billed_at);
CREATE INDEX IF NOT EXISTS idx_reserved_ips_active_billing
    ON reserved_ips(status, last_billed_at)
    WHERE status = 'active';

COMMENT ON TABLE reserved_ips IS 'Customer-owned reserved public IPv4 addresses; billed hourly while status=active.';
COMMENT ON COLUMN reserved_ips.vps_instance_id IS 'VPS currently assigned this IP (NULL if held unassigned).';
COMMENT ON COLUMN reserved_ips.last_billed_at IS 'Hourly billing cursor; NULL means bill from created_at on first run.';

DROP TRIGGER IF EXISTS reserved_ips_updated_at ON reserved_ips;
CREATE TRIGGER reserved_ips_updated_at
    BEFORE UPDATE ON reserved_ips
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ---------------------------------------------------------------------------
-- 3) Billing ledger (mirrors volume_billing)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reserved_ip_billing (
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

CREATE INDEX IF NOT EXISTS idx_reserved_ip_billing_ip_id ON reserved_ip_billing(reserved_ip_id);
CREATE INDEX IF NOT EXISTS idx_reserved_ip_billing_organization_id ON reserved_ip_billing(organization_id);
CREATE INDEX IF NOT EXISTS idx_reserved_ip_billing_period ON reserved_ip_billing(billing_period_start, billing_period_end);
CREATE INDEX IF NOT EXISTS idx_reserved_ip_billing_status ON reserved_ip_billing(status);
CREATE INDEX IF NOT EXISTS idx_reserved_ip_billing_payment_txn ON reserved_ip_billing(payment_transaction_id)
    WHERE payment_transaction_id IS NOT NULL;

COMMENT ON TABLE reserved_ip_billing IS 'Hourly billing records for reserved IPv4 addresses.';

COMMIT;

SELECT 'reserved_ip_pricing' AS table_name, COUNT(*) AS row_count FROM reserved_ip_pricing;
SELECT 'reserved_ips' AS table_name, COUNT(*) AS row_count FROM reserved_ips;
SELECT 'reserved_ip_billing' AS table_name, COUNT(*) AS row_count FROM reserved_ip_billing;
