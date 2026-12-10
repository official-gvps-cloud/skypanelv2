/**
 * Changelog Sync Service
 *
 * Background job that polls GitHub for new commits, persists them immediately
 * as deterministic fallbacks, then AI-summarizes (OpenCode → Z.AI) any rows
 * still marked fallback. The LLM touches each commit until it succeeds (sha is
 * the PK); page requests are primarily DB reads, with a GET-path catch-up for
 * missing SHAs so a hung summarizer cannot hide new pushes.
 *
 * Registered as `changelog.sync` in the automation catalog from api/server.ts
 * (timers gated by STARTUP_SIDE_EFFECTS_ENABLED). Uses forceRefresh=true so
 * the 5-minute GitHub cache never blocks new commits from appearing.
 */

import { config } from '../config/index.js';
import { fetchGitHubCommits } from './githubService.js';
import type { GitHubCommit } from './githubService.js';
import {
  buildChangelogEntries,
  persistMissingCommitsAsFallback,
  saveChangelogEntryToDb,
  getStoredFallbackEntries,
  isChangelogLlmConfigured,
  isOpencodeConfigured,
  isZaiLlmConfigured,
} from './changelogService.js';

/** How many recent commits to check each tick. */
const SYNC_COMMIT_LIMIT = 30;

/** Max new commits to AI-summarize per tick (GitHub fetch may return more). */
const NEW_COMMIT_SUMMARY_LIMIT = () =>
  Math.max(1, config.CHANGELOG_NEW_COMMIT_LIMIT ?? 5);

/** Cap on how many fallback entries to retry per tick (avoids LLM bursts). */
const FALLBACK_RETRY_LIMIT = () =>
  Math.max(1, config.CHANGELOG_LLM_MAX_PER_TICK ?? 3);

let intervalId: NodeJS.Timeout | null = null;
let running = false;

function toLlmCommit(entry: {
  sha: string;
  shortSha: string;
  rawTitle: string;
  body: string;
  date: string;
  author: GitHubCommit['author'];
}): GitHubCommit {
  return {
    sha: entry.sha,
    shortSha: entry.shortSha,
    title: entry.rawTitle,
    description: entry.body,
    date: entry.date,
    author: entry.author,
    url: '',
  };
}

/**
 * Run one sync cycle.
 *
 * Phase 1 — new commits: fetch GitHub (force-refresh), insert any missing SHAs
 *   as fallback immediately (uncapped by LLM quota), then AI-summarize up to
 *   CHANGELOG_NEW_COMMIT_LIMIT of those new rows.
 *
 * Phase 2 — retry fallbacks: find stored entries still marked 'fallback', re-run
 *   the LLM chain (OpenCode then Z.AI), and upgrade them to 'ai'. Only runs when
 *   at least one LLM provider is configured; self-drains once all fallbacks are
 *   upgraded.
 */
export async function runChangelogSync(): Promise<void> {
  if (running) return; // guard against overlapping ticks
  running = true;

  try {
    // ── Phase 1: persist new commits first, then summarize ────────────────
    const commits = await fetchGitHubCommits(SYNC_COMMIT_LIMIT, true);

    if (commits.length > 0) {
      const missing = await persistMissingCommitsAsFallback(commits);
      if (missing.length > 0) {
        console.log(
          `[changelog-sync] phase 1: persisted ${missing.length} new commit(s) as fallback (${missing[0].shortSha}…)`,
        );

        if (isChangelogLlmConfigured()) {
          const llmTargets = missing.slice(0, NEW_COMMIT_SUMMARY_LIMIT());
          const entries = await buildChangelogEntries(llmTargets, { useAi: true });
          const upgrades = entries.filter((e) => e.summarySource === 'ai');
          if (upgrades.length > 0) {
            await Promise.allSettled(upgrades.map((entry) => saveChangelogEntryToDb(entry)));
          }
          console.log(
            `[changelog-sync] phase 1: upgraded ${upgrades.length} of ${llmTargets.length} new commit(s) to AI`,
          );
        }
      }
    }

    // ── Phase 2: retry fallback entries ───────────────────────────────────
    if (isChangelogLlmConfigured()) {
      const fallbacks = await getStoredFallbackEntries(FALLBACK_RETRY_LIMIT());

      if (fallbacks.length > 0) {
        console.log(
          `[changelog-sync] phase 2: retrying ${fallbacks.length} fallback entr${fallbacks.length === 1 ? 'y' : 'ies'} with the LLM`,
        );

        const asCommits = fallbacks.map(toLlmCommit);
        const entries = await buildChangelogEntries(asCommits, { useAi: true });
        const upgrades = entries.filter((e) => e.summarySource === 'ai');

        if (upgrades.length > 0) {
          await Promise.allSettled(upgrades.map((entry) => saveChangelogEntryToDb(entry)));
          console.log(
            `[changelog-sync] phase 2: upgraded ${upgrades.length} of ${fallbacks.length} fallback entr${fallbacks.length === 1 ? 'y' : 'ies'} to AI`,
          );
        }
      }
    }
  } catch (error) {
    console.error('[changelog-sync] failed:', error);
    throw error;
  } finally {
    running = false;
  }
}

/** Config warnings extracted so the catalog can log them without owning a timer. */
export function logChangelogSyncConfiguration(): void {
  if (!isChangelogLlmConfigured()) {
    console.warn(
      '⚠ Changelog AI summaries disabled — set OPENCODE_API_KEY and OPENCODE_MODEL, or ZAI_API_KEY / ZAI_API_URL / ZAI_MODEL, in .env to enable LLM-generated release notes. Falling back to deterministic commit parsing.',
    );
  } else if (!isOpencodeConfigured() && isZaiLlmConfigured()) {
    console.log(
      '[changelog-sync] OpenCode unset; using Z.AI credentials for changelog summaries.',
    );
  }
}

/** Start the recurring sync (idempotent — safe to call multiple times). Kept for compat; the automation catalog owns the timer. */
export function startChangelogSync(intervalMs: number): void {
  if (intervalId) return;

  logChangelogSyncConfiguration();

  intervalId = setInterval(() => {
    runChangelogSync().catch((err) =>
      console.error('[changelog-sync] scheduled run failed:', err),
    );
  }, intervalMs);
  console.log(`[changelog-sync] started (every ${intervalMs / 1000}s)`);
}

/** Stop the recurring sync. */
export function stopChangelogSync(): void {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
}
