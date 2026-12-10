-- Migration 188: Service work queues (transfers, cancellations, upgrade/downgrade).
-- Staff-mediated lifecycle requests. Approve/reject does not execute provider
-- actions in v1 — completing the work still happens on the existing VPS/hosting
-- / App Platform surfaces; this table is the queue.

CREATE TABLE IF NOT EXISTS service_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  service_type VARCHAR(32) NOT NULL
    CHECK (service_type IN ('vps', 'hosting', 'platform')),
  service_id UUID NOT NULL,
  kind VARCHAR(32) NOT NULL
    CHECK (kind IN ('transfer', 'cancellation', 'upgrade', 'downgrade')),
  status VARCHAR(32) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'completed')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_service_requests_org
  ON service_requests (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_service_requests_status
  ON service_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_service_requests_kind
  ON service_requests (kind, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_service_requests_service
  ON service_requests (service_type, service_id, created_at DESC);

-- One open request per kind per service so customers cannot flood the queue.
CREATE UNIQUE INDEX IF NOT EXISTS idx_service_requests_pending_unique
  ON service_requests (organization_id, service_type, service_id, kind)
  WHERE status = 'pending';
