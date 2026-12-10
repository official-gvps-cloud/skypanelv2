-- Runtime toggle row for the AI support chat widget (mirrors linode/enhance pattern).
-- Replaces the former SUPPORT_CHAT_ENABLED env var; the widget is now toggled
-- from the admin Product Availability panel (/admin#feature-toggles).
INSERT INTO platform_integrations (slug, display_name, description, enabled, env_required)
VALUES (
  'support_chat',
  'AI Support Chat',
  'Z.AI-powered floating support assistant: answers product questions from docs/FAQ/pricing and can escalate to a ticket.',
  true,
  ARRAY['ZAI_API_KEY','ZAI_API_URL','ZAI_MODEL']::text[]
)
ON CONFLICT (slug) DO NOTHING;
