-- Migration 134: Slack webhook integrations
--
-- Admin-configured Slack incoming-webhook destinations that receive a
-- notification when key business events occur (registration, login, 2FA
-- changes, payments, VPS/hosting creation, support tickets, fraud blocks). This
-- mirrors the Discord webhook integration (migration 087) end-to-end and shares
-- the same notificationService pipeline. The webhook URL embeds a secret token,
-- so it is stored AES-256-GCM encrypted (webhook_url_enc) using the 'webhook'
-- key type in api/lib/crypto.ts (WEBHOOK_URL_SECRET, falling back to
-- SSH_CRED_SECRET). The URL is decrypted only at send time; all read responses
-- mask it.
--
-- event_types holds the raw activity_logs.event_type strings the dispatcher
-- matches incoming notifications against (see SLACK_WEBHOOK_EVENT_TYPES in
-- api/services/slackWebhookService.ts, kept in sync with the
-- notify_new_activity() trigger IN-list in api/services/activityLogger.ts).
--
-- Append-only.

CREATE TABLE IF NOT EXISTS slack_webhooks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  webhook_url_enc TEXT NOT NULL,
  event_types TEXT[] NOT NULL DEFAULT '{}',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Only enabled webhooks are ever queried at send time; the partial index keeps
-- the hot path index-only and small.
CREATE INDEX IF NOT EXISTS idx_slack_webhooks_enabled
  ON slack_webhooks (enabled)
  WHERE enabled = TRUE;

COMMENT ON TABLE slack_webhooks IS
  'Admin-configured Slack webhook destinations. webhook_url_enc is AES-256-GCM encrypted (crypto.ts ''webhook'' key type). event_types holds raw activity event_type strings to match incoming notifications against.';
