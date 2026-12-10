-- Migration 125: Point interactive API docs links at /api-docs
--
-- Migration 124 rewrote href="/api-docs" → href="/docs/api-reference" when the
-- authenticated explorer was mistakenly removed. The public
-- /docs/api-reference explorer is retired; restore bare explorer links to
-- /api-docs (auth-gated portal page). CMS article deep-links such as
-- /docs/api-reference/authentication are preserved.
--
-- Forward-only and idempotent. Temporarily shields article deep-links so a
-- simple REPLACE cannot turn them into /api-docs/authentication.

-- 1) Shield deep-links under /docs/api-reference/...
UPDATE documentation_articles
SET content = REPLACE(
      content,
      'href="/docs/api-reference/',
      'href="__DOCS_API_REF_ARTICLE__/'
    ),
    updated_at = NOW()
WHERE content LIKE '%href="/docs/api-reference/%';

-- 2) Rewrite bare explorer URLs (with or without trailing slash)
UPDATE documentation_articles
SET content = REPLACE(
      content,
      'href="/docs/api-reference/"',
      'href="/api-docs"'
    ),
    updated_at = NOW()
WHERE content LIKE '%href="/docs/api-reference/"%';

UPDATE documentation_articles
SET content = REPLACE(
      content,
      'href="/docs/api-reference"',
      'href="/api-docs"'
    ),
    updated_at = NOW()
WHERE content LIKE '%href="/docs/api-reference"%';

-- 3) Restore shielded article deep-links
UPDATE documentation_articles
SET content = REPLACE(
      content,
      'href="__DOCS_API_REF_ARTICLE__/',
      'href="/docs/api-reference/'
    ),
    updated_at = NOW()
WHERE content LIKE '%href="__DOCS_API_REF_ARTICLE__/%';
