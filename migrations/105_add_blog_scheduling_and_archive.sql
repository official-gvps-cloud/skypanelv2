-- Migration 105: Blog scheduled publishing + archived status
--
-- Context: admin blog posts only support a draft/published binary, and there
-- is no way to schedule a post to go live at a future date without an
-- engineer manually flipping status at the right moment. This adds:
--   - blog_posts.publish_at: nullable target go-live timestamp set by an
--     admin. When status = 'published' and publish_at is in the future, the
--     post is effectively "scheduled" (see computed_status in
--     api/routes/admin/blog.ts) — public routes gate on this column so a
--     scheduled post does not leak onto the public blog before its time.
--   - 'archived' as a third allowed blog_posts.status value, beyond the
--     previous draft/published binary.
--
-- No automatic cron flips status at publish_at time (deliberately out of
-- scope per the rebuild plan) — the raw `status` column is set by an admin
-- and stays 'published' regardless of publish_at; only the computed label
-- and public-visibility gate care about publish_at.

ALTER TABLE blog_posts
  ADD COLUMN IF NOT EXISTS publish_at TIMESTAMPTZ;

ALTER TABLE blog_posts
  DROP CONSTRAINT IF EXISTS blog_posts_status_check;

ALTER TABLE blog_posts
  ADD CONSTRAINT blog_posts_status_check CHECK (status IN ('draft', 'published', 'archived'));

CREATE INDEX IF NOT EXISTS idx_blog_posts_publish_at ON blog_posts(publish_at) WHERE publish_at IS NOT NULL;
