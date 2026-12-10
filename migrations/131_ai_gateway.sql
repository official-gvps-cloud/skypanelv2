-- Migration 131: AI Gateway (Kilo reseller) schema
-- platform_integrations row + catalog, usage, widget, and chat session tables.

INSERT INTO platform_integrations (slug, display_name, description, enabled, env_required)
VALUES (
  'ai',
  'AI Gateway',
  'Resell AI models via Kilo Gateway with wallet billing.',
  false,
  ARRAY['KILO_API_KEY']::text[]
)
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS ai_models (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  upstream_model_id TEXT NOT NULL UNIQUE,
  client_model_id TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  owned_by_label TEXT,
  pricing_mode TEXT NOT NULL DEFAULT 'synced' CHECK (pricing_mode IN ('synced', 'fixed')),
  kilo_prompt_per_token NUMERIC(20, 12),
  kilo_completion_per_token NUMERIC(20, 12),
  sell_prompt_per_million NUMERIC(20, 6) NOT NULL DEFAULT 0,
  sell_completion_per_million NUMERIC(20, 6) NOT NULL DEFAULT 0,
  context_length INT,
  capabilities JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_free_upstream BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN NOT NULL DEFAULT false,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_usage_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  user_id UUID REFERENCES users(id),
  api_key_id UUID,
  widget_id UUID,
  source TEXT NOT NULL CHECK (source IN ('api', 'portal', 'compare', 'widget', 'cli')),
  client_model_id TEXT NOT NULL,
  upstream_model_id TEXT NOT NULL,
  request_id TEXT,
  prompt_tokens INT NOT NULL DEFAULT 0,
  completion_tokens INT NOT NULL DEFAULT 0,
  cache_write_tokens INT NOT NULL DEFAULT 0,
  cache_hit_tokens INT NOT NULL DEFAULT 0,
  wholesale_cost_usd NUMERIC(20, 8) NOT NULL DEFAULT 0,
  customer_charge_usd NUMERIC(20, 8) NOT NULL DEFAULT 0,
  payment_transaction_id UUID,
  status TEXT NOT NULL DEFAULT 'completed',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ai_usage_events_org_created_idx
  ON ai_usage_events (organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_chat_widgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  created_by UUID REFERENCES users(id),
  name TEXT NOT NULL,
  public_id TEXT NOT NULL UNIQUE,
  token_hash TEXT NOT NULL,
  token_prefix TEXT NOT NULL,
  allowed_origins TEXT[] NOT NULL DEFAULT '{}',
  default_client_model_id TEXT,
  system_prompt TEXT,
  branding JSONB NOT NULL DEFAULT '{}'::jsonb,
  rate_limit_per_hour INT NOT NULL DEFAULT 60,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ai_chat_widgets_org_idx
  ON ai_chat_widgets (organization_id);

CREATE TABLE IF NOT EXISTS ai_chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  widget_id UUID REFERENCES ai_chat_widgets(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id),
  source TEXT NOT NULL CHECK (source IN ('portal', 'widget')),
  messages JSONB NOT NULL DEFAULT '[]'::jsonb,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ai_chat_sessions_expires_idx
  ON ai_chat_sessions (expires_at);
