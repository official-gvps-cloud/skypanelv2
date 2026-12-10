-- Migration 194: Follow-up to 193 — the api-keys article embeds the VPS API
-- example URL without the "curl " prefix, so 193's REPLACE was a no-op there.
-- REPLACE() stays a no-op when the string is absent.

UPDATE documentation_articles SET content = REPLACE(content,
  '{{PLATFORM_URL}}/api/vps',
  '{{PLATFORM_URL}}/api/documentation/categories'),
  updated_at = NOW()
WHERE slug = 'api-keys';
