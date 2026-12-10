-- Migration 172: Drop the hardcoded "SkyPanel" product name from the App
-- Platform blog post. Customer-facing copy uses platform_settings.branding
-- company_name (the same value seed-branding.js writes from .env).

UPDATE blog_posts
SET
  content = REPLACE(
    content,
    'in SkyPanel',
    'in ' || COALESCE(
      NULLIF(
        NULLIF(
          (SELECT value->>'company_name' FROM platform_settings WHERE key = 'branding'),
          ''
        ),
        'the platform'
      ),
      'the console'
    )
  ),
  updated_at = NOW()
WHERE slug = 'your-docker-apps-should-live-on-a-server-you-control'
  AND published_year = 2026
  AND content LIKE '%in SkyPanel%';
