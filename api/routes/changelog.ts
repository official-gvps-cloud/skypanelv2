/**
 * Public Changelog Route
 * Serves AI-enriched changelog entries derived from the repository's commit
 * history. Public (anonymous) — no auth required.
 */
import { Router, type Request, type Response } from 'express';
import { fetchGitHubCommits } from '../services/githubService.js';
import {
  getChangelogEntriesFromDb,
  isChangelogLlmConfigured,
  persistMissingCommitsAsFallback,
} from '../services/changelogService.js';

const router = Router();

/**
 * Get recent changelog entries
 * GET /api/changelog?limit=20
 *
 * Query params:
 *   - limit: number (default: 20, clamped 1–100)
 *
 * Reads pre-computed entries from the `changelog_entries` table (populated by
 * the background sync job). If GitHub has SHAs not yet in the table, those
 * commits are inserted as deterministic fallbacks (no LLM on this path) so a
 * hung summarizer cannot hide new pushes. First boot with an empty table uses
 * the same catch-up.
 *
 * Response: { entries: ChangelogEntry[], generated: boolean }
 *   `generated` is true when AI summaries were used for at least one entry.
 */
router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 20, 1), 100);

    let entries = await getChangelogEntriesFromDb(limit);

    // Catch-up: persist any GitHub commits missing from the table as fallback
    // so /changelog stays current even when the sync LLM is stuck. Cached
    // (5-min TTL) so anonymous traffic cannot hammer the GitHub API directly.
    const commits = await fetchGitHubCommits(limit);
    if (commits.length > 0) {
      const missing = await persistMissingCommitsAsFallback(commits);
      if (missing.length > 0 || entries.length === 0) {
        entries = await getChangelogEntriesFromDb(limit);
      }
    }

    res.json({
      entries,
      generated: isChangelogLlmConfigured()
        ? entries.some((e) => e.summarySource === 'ai')
        : false,
    });
  } catch (error: any) {
    console.error('Changelog fetch error:', error);
    res.status(500).json({
      error: 'Failed to fetch changelog',
      details: error.message,
    });
  }
});

export default router;
