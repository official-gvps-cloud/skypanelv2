-- Migration 108: Support ticket attachment scan hold-queue + BitNinja integration
--
-- Adds a per-attachment scan-status lifecycle so attachments are gated by the
-- BitNinja malware pipeline before they become downloadable:
--   pending   -> just uploaded; awaiting verdict (sync hash scan said 'unknown',
--                so the file is held while BitNinja's agent deep-scans it).
--   clean     -> synchronous cloud hash scan returned 'clean' (immediately downloadable).
--   malicious -> BitNinja flagged it; download blocked unless an admin approves.
--   approved  -> admin override of a malicious/flagged file (downloadable).
--   released  -> hold timer expired with no malicious verdict (downloadable).
--   rejected  -> known malware rejected at upload (row kept for audit; file deleted).
--
-- Also stores the file MD5 (for the sync cloud hash scan) and a JSONB verdict,
-- plus an append-only event log for every scan transition (for the dashboard).
-- Idempotent: ALTER ... ADD COLUMN IF NOT EXISTS + CREATE TABLE IF NOT EXISTS.

ALTER TABLE support_ticket_attachments
  ADD COLUMN IF NOT EXISTS scan_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (scan_status IN ('pending','clean','malicious','approved','released','rejected')),
  ADD COLUMN IF NOT EXISTS md5 CHAR(32),
  ADD COLUMN IF NOT EXISTS scan_verdict JSONB,
  ADD COLUMN IF NOT EXISTS scan_source TEXT,
  ADD COLUMN IF NOT EXISTS scanned_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_support_ticket_attachments_scan_status
  ON support_ticket_attachments (scan_status, created_at);

CREATE TABLE IF NOT EXISTS malware_scan_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attachment_id UUID REFERENCES support_ticket_attachments(id) ON DELETE CASCADE,
  event TEXT NOT NULL,            -- 'flagged' | 'clean' | 'released' | 'approved' | 'blocked' | 'rejected'
  source TEXT NOT NULL,           -- 'bitninja-cloud' | 'bitninja-webhook' | 'timeout-release' | 'admin-manual'
  threat_name TEXT,
  payload JSONB,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_malware_scan_events_attachment
  ON malware_scan_events (attachment_id);
CREATE INDEX IF NOT EXISTS idx_malware_scan_events_received
  ON malware_scan_events (received_at DESC);

-- Adjustable hold-minutes setting (mirrors migration 104 / network_shield pattern).
-- Admin edits survive redeploy because of ON CONFLICT DO NOTHING.
INSERT INTO platform_settings (key, value)
VALUES ('attachment_scan', '{"holdMinutes": 30}'::jsonb)
ON CONFLICT (key) DO NOTHING;
