-- Migration 182: Durable outbound email notification queue
--
-- Every outbound email is recorded before delivery. Workers atomically claim
-- pending rows, retry transient failures with exponential backoff, and retain
-- terminal failures for explicit admin retry. Payloads are stored as JSONB
-- (AES-GCM ciphertext in payload.encrypted) and redacted after successful send.

CREATE TABLE IF NOT EXISTS notification_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  template VARCHAR(150) NOT NULL DEFAULT 'custom',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  last_error TEXT,
  sent_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  lease_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_queue_status
  ON notification_queue(status, updated_at, created_at);

CREATE INDEX IF NOT EXISTS idx_notification_queue_organization_id
  ON notification_queue(organization_id);

DROP TRIGGER IF EXISTS notification_queue_updated_at ON notification_queue;
CREATE TRIGGER notification_queue_updated_at
  BEFORE UPDATE ON notification_queue
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
