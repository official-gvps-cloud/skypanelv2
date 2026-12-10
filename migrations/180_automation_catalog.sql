-- Migration 180: Automation catalog (WiseCP-style panel cron list).
-- Named, pausable background tasks with recorded run history.
-- Idempotent: IF NOT EXISTS / ON CONFLICT-safe indexes.

CREATE TABLE IF NOT EXISTS automation_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key VARCHAR(100) NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    schedule_label TEXT NOT NULL,
    interval_ms INTEGER,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    last_run_at TIMESTAMPTZ,
    last_status VARCHAR(20)
        CHECK (last_status IS NULL OR last_status IN ('running', 'success', 'skipped', 'error')),
    last_duration_ms INTEGER,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS automation_task_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id UUID NOT NULL REFERENCES automation_tasks(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL
        CHECK (status IN ('running', 'success', 'skipped', 'error')),
    trigger VARCHAR(20) NOT NULL DEFAULT 'scheduled'
        CHECK (trigger IN ('scheduled', 'manual', 'initial', 'self_test')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ,
    duration_ms INTEGER,
    error TEXT,
    meta JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_automation_task_runs_task_started
    ON automation_task_runs (task_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_automation_tasks_enabled
    ON automation_tasks (enabled);
