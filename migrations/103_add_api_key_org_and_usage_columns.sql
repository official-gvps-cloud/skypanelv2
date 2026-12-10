-- Migration 103: user_api_keys.organization_id + request_count_total
--
-- organization_id: nullable, best-effort backfilled below. A key's owning
-- user may belong to zero, one, or many organizations (organization_members);
-- we only backfill the unambiguous case (exactly one membership). Ambiguous
-- or membership-less keys are left NULL rather than guessed -- an admin can
-- assign the correct org by hand via the new admin API key routes.
--
-- request_count_total: running lifetime counter, incremented in the same
-- UPDATE that already bumps last_used_at on every authenticated request
-- (api/routes/apiKeys/middleware.ts) -- no extra query round-trip. This is a
-- running total only, not time-bucketed analytics (explicitly out of scope
-- per the plan).

ALTER TABLE user_api_keys
    ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL;

ALTER TABLE user_api_keys
    ADD COLUMN IF NOT EXISTS request_count_total BIGINT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_user_api_keys_organization_id
    ON user_api_keys (organization_id);

-- Best-effort backfill: only for keys whose owning user belongs to exactly
-- one organization. Zero or multiple memberships are left NULL (do not guess).
UPDATE user_api_keys ak
SET organization_id = unambiguous.organization_id
FROM (
    SELECT user_id, (ARRAY_AGG(DISTINCT organization_id))[1] AS organization_id
    FROM organization_members
    GROUP BY user_id
    HAVING COUNT(DISTINCT organization_id) = 1
) unambiguous
WHERE ak.user_id = unambiguous.user_id
  AND ak.organization_id IS NULL;
