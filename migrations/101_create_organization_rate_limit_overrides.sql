-- Migration 101: Per-organization rate limit overrides
--
-- Exact sibling of user_rate_limit_overrides (migrations/001_initial_schema.sql),
-- keyed by organization_id instead of user_id. An org is throttled as a unit
-- only when an admin sets an explicit override here -- no automatic org-wide
-- cap formula. Enforced as an additional ceiling on top of the per-user/
-- per-api-key limit in api/middleware/rateLimiting.ts (smartRateLimit).

CREATE TABLE IF NOT EXISTS organization_rate_limit_overrides (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    max_requests INTEGER NOT NULL CHECK (max_requests > 0),
    window_ms INTEGER NOT NULL CHECK (window_ms > 0),
    reason TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    expires_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT organization_rate_limit_overrides_unique_org UNIQUE (organization_id)
);

CREATE INDEX IF NOT EXISTS idx_organization_rate_limit_overrides_expires_at
    ON organization_rate_limit_overrides (expires_at);

CREATE INDEX IF NOT EXISTS idx_organization_rate_limit_overrides_created_by
    ON organization_rate_limit_overrides (created_by);

CREATE TRIGGER update_organization_rate_limit_overrides_updated_at
BEFORE UPDATE ON organization_rate_limit_overrides
FOR EACH ROW
EXECUTE FUNCTION update_updated_at_column();
