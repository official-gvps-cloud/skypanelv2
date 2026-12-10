-- Migration 181: Durable provisioning job queue.
-- Every provider lifecycle operation (Linode VPS create/terminate/suspend,
-- Enhance hosting create/terminate/suspend/unsuspend) is recorded as a
-- provisioning_jobs row with attempt counts, status, and a run_at cursor so
-- failed work can be retried from the admin queue UI or by the background
-- worker. See api/services/provisioningQueueService.ts.

CREATE TABLE IF NOT EXISTS provisioning_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider VARCHAR(32) NOT NULL,
    action VARCHAR(48) NOT NULL,
    target_type VARCHAR(48) NOT NULL,
    -- NULL until the local resource row exists (e.g. VPS create inserts the
    -- vps_instances row only after the provider call succeeds).
    target_id VARCHAR(255),
    -- Non-sensitive job input. Secrets (root passwords, provider tokens) are
    -- never stored here; handlers rebuild them from encrypted columns.
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    -- Handler result, persisted on success so an inline caller that lost the
    -- claim race to the worker can still build its response from the row.
    result JSONB,
    status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'running', 'succeeded', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    last_error TEXT,
    -- Next time the job becomes eligible for the background worker. Manual
    -- retries reset this to NOW().
    run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Worker claim path: due pending jobs ordered by run_at.
CREATE INDEX IF NOT EXISTS idx_provisioning_jobs_status_run_at
    ON provisioning_jobs (status, run_at);

CREATE INDEX IF NOT EXISTS idx_provisioning_jobs_organization_id
    ON provisioning_jobs (organization_id);

CREATE INDEX IF NOT EXISTS idx_provisioning_jobs_provider
    ON provisioning_jobs (provider);

CREATE INDEX IF NOT EXISTS idx_provisioning_jobs_target
    ON provisioning_jobs (target_type, target_id);
