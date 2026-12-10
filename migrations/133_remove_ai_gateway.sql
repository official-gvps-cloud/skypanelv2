-- Migration 133: Remove AI Gateway (Kilo reseller) schema
-- Reverses objects introduced by 131_ai_gateway.sql (and app-written kilo_credentials).
-- Allowlist ONLY — no CASCADE, no other tables/rows.
-- Apply with: node scripts/run-migration.js

-- FK order: sessions -> widgets; usage/models have no cross-table FKs among ai_*
DROP TABLE IF EXISTS ai_chat_sessions;
DROP TABLE IF EXISTS ai_chat_widgets;
DROP TABLE IF EXISTS ai_usage_events;
DROP TABLE IF EXISTS ai_models;

DELETE FROM platform_integrations WHERE slug = 'ai';
DELETE FROM platform_settings WHERE key = 'kilo_credentials';
