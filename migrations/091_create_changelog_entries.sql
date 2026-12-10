-- Migration 091: Create changelog_entries table
-- Stores AI-summarized git commits for the public /changelog page.
--
-- Context: Previously, /changelog called the GitHub API + LLM on every page
-- load (slow, laggy, burned API quota). Now a background sync job
-- (changelogSyncService) polls GitHub every 5 min, AI-summarizes any commits
-- not yet stored, and inserts them here. The LLM touches each commit exactly
-- once — sha is the primary key and ON CONFLICT DO NOTHING makes the upsert
-- idempotent. Page requests are pure DB reads (instant).

CREATE TABLE IF NOT EXISTS changelog_entries (
  sha               VARCHAR(40) PRIMARY KEY,
  short_sha         VARCHAR(7)  NOT NULL,
  raw_title         TEXT        NOT NULL,
  type              VARCHAR(20),          -- 'feat' | 'fix' | 'perf' | ... | NULL
  type_label        VARCHAR(20) NOT NULL, -- 'New' | 'Fix' | 'Update' | ...
  scope             TEXT,                 -- conventional-commit scope or NULL
  subject           TEXT        NOT NULL,
  body              TEXT        NOT NULL DEFAULT '',
  summary           TEXT        NOT NULL, -- AI prose or deterministic fallback
  summary_source    VARCHAR(10) NOT NULL, -- 'ai' | 'fallback'
  author_name       TEXT        NOT NULL,
  author_username   TEXT        NOT NULL,
  author_avatar_url TEXT        NOT NULL DEFAULT '',
  commit_date       TIMESTAMPTZ NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_changelog_entries_date
  ON changelog_entries (commit_date DESC);

COMMENT ON TABLE changelog_entries IS
  'AI-summarized git commits for the public /changelog page. Populated by the background changelog sync job (changelogSyncService). Each commit is summarized once (sha is PK); the LLM never re-runs for an existing row.';
