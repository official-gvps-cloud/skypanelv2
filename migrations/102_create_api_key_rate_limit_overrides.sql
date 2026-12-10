-- Migration 102: Per-API-key rate limit overrides
--
-- Exact sibling of user_rate_limit_overrides (migrations/001_initial_schema.sql),
-- keyed by api_key_id instead of user_id. When an API key has no override, the
-- request falls back to the user-level override (user_rate_limit_overrides),
-- then to the base per-user-type limit. See api/middleware/rateLimiting.ts.

CREATE TABLE IF NOT EXISTS api_key_rate_limit_overrides (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    api_key_id UUID NOT NULL REFERENCES user_api_keys(id) ON DELETE CASCADE,
    max_requests INTEGER NOT NULL CHECK (max_requests > 0),
    window_ms INTEGER NOT NULL CHECK (window_ms > 0),
    reason TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    expires_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT api_key_rate_limit_overrides_unique_key UNIQUE (api_key_id)
);

CREATE INDEX IF NOT EXISTS idx_api_key_rate_limit_overrides_expires_at
    ON api_key_rate_limit_overrides (expires_at);

CREATE INDEX IF NOT EXISTS idx_api_key_rate_limit_overrides_created_by
    ON api_key_rate_limit_overrides (created_by);

CREATE TRIGGER update_api_key_rate_limit_overrides_updated_at
BEFORE UPDATE ON api_key_rate_limit_overrides
FOR EACH ROW
EXECUTE FUNCTION update_updated_at_column();
