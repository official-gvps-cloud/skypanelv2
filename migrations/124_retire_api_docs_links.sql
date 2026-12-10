-- Migration 124: Retire /api-docs links in published documentation
--
-- The guest/auth `/api-docs` explorer page has been removed. Point remaining
-- in-article links at the docs API reference category instead.
--
-- Forward-only and idempotent. Article bodies may use CRLF; the needle is a
-- single-line href fragment so newline encoding does not matter. Scoped by
-- LIKE so environments without the original text are left untouched.

UPDATE documentation_articles
SET content = REPLACE(
      content,
      'href="/api-docs"',
      'href="/docs/api-reference"'
    ),
    updated_at = NOW()
WHERE content LIKE '%href="/api-docs"%';
