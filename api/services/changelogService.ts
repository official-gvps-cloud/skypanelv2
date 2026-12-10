/**
 * Changelog Service for SkyPanelV2
 *
 * Turns raw GitHub commits into human-readable changelog entries.
 *
 * The repository is private, so commit permalinks on github.com 404 for
 * visitors. Instead of linking out, we generate self-contained, plain-English
 * release notes for each commit using an OpenAI-compatible LLM. OpenCode Zen
 * is tried first; if it errors, rate-limits, or returns unusable prose, the
 * existing Z.AI support-chat credentials (ZAI_*) are used. When neither
 * provider is configured — or both fail — we fall back to a deterministic
 * conventional-commit parse so the page never breaks.
 */

import { config } from '../config/index.js';
import { query } from '../lib/database.js';
import type { GitHubCommit } from './githubService.js';
import { resolveZaiChatCompletionsUrl } from './supportChatService.js';

export interface ChangelogEntry {
  sha: string;
  shortSha: string;
  rawTitle: string;
  type: string | null;
  typeLabel: string;
  scope: string | null;
  subject: string;
  body: string;
  /** AI prose (or a deterministic fallback). */
  summary: string;
  /** Whether `summary` came from the LLM or the fallback parser. */
  summarySource: 'ai' | 'fallback';
  date: string;
  author: {
    name: string;
    username: string;
    avatarUrl: string;
  };
}

// ─── Conventional-commit parsing ──────────────────────────────────────────────

const CONVENTIONAL_RE =
  /^(feat|fix|perf|refactor|chore|docs|style|test|build|ci|revert|improvement|security)(?:\(([^)]+)\))?!?:\s*(.+)$/i;

const TYPE_LABELS: Record<string, string> = {
  feat: 'New',
  fix: 'Fix',
  perf: 'Performance',
  refactor: 'Refactor',
  chore: 'Maintenance',
  docs: 'Docs',
  style: 'Style',
  test: 'Test',
  build: 'Build',
  ci: 'CI',
  revert: 'Revert',
  improvement: 'Improvement',
  security: 'Security',
};

interface ParsedCommit {
  type: string | null;
  typeLabel: string;
  scope: string | null;
  subject: string;
}

/**
 * Parse a conventional-commit title into its type / scope / subject.
 * Non-conventional titles come back as `{ type: null, typeLabel: 'Update' }`.
 */
export function parseConventionalCommit(title: string): ParsedCommit {
  const match = title.trim().match(CONVENTIONAL_RE);
  if (!match) {
    return { type: null, typeLabel: 'Update', scope: null, subject: title.trim() };
  }
  const type = match[1].toLowerCase();
  const scope = match[2] ? match[2].trim() : null;
  const subject = match[3].trim();
  return { type, typeLabel: TYPE_LABELS[type] ?? 'Update', scope, subject };
}

// ─── AI summary generation (OpenCode Zen → Z.AI failover) ─────────────────────

const SUMMARY_TIMEOUT_MS = 15_000;
const MIN_USABLE_SUMMARY_CHARS = 20;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type ChangelogLlmProviderName = 'opencode' | 'zai';

interface ChangelogLlmProvider {
  name: ChangelogLlmProviderName;
  apiKey: string;
  model: string;
  endpoint: string;
  extraBody?: Record<string, unknown>;
}

class ChangelogRateLimitError extends Error {
  retryAfterMs?: number;
  provider: ChangelogLlmProviderName;

  constructor(provider: ChangelogLlmProviderName, retryAfterMs?: number) {
    super('LLM rate limited');
    this.name = 'ChangelogRateLimitError';
    this.provider = provider;
    this.retryAfterMs = retryAfterMs;
  }
}

function parseRetryAfterMs(response: Response): number | undefined {
  const header = response.headers.get('Retry-After');
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.ceil(seconds * 1000);
  }
  const dateMs = Date.parse(header);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now();
    return delta > 0 ? delta : undefined;
  }
  return undefined;
}

export interface ChangelogBatchOptions {
  concurrency?: number;
  delayMs?: number;
}

/**
 * Whether OpenCode Zen is fully configured. Both OPENCODE_API_KEY and
 * OPENCODE_MODEL must be set — there is no hardcoded default model.
 */
export function isOpencodeConfigured(): boolean {
  return !!(config.OPENCODE_API_KEY && config.OPENCODE_MODEL);
}

/**
 * Whether the existing Z.AI support-chat credentials can be used as a
 * changelog LLM failover (or as the sole provider when OpenCode is unset).
 * The support-chat admin toggle is not a gate here.
 */
export function isZaiLlmConfigured(): boolean {
  return !!(config.ZAI_API_KEY && config.ZAI_API_URL && config.ZAI_MODEL);
}

/** True when at least one changelog LLM provider is configured. */
export function isChangelogLlmConfigured(): boolean {
  return isOpencodeConfigured() || isZaiLlmConfigured();
}

function getChangelogLlmProviders(): ChangelogLlmProvider[] {
  const providers: ChangelogLlmProvider[] = [];

  if (isOpencodeConfigured() && config.OPENCODE_API_KEY && config.OPENCODE_MODEL) {
    providers.push({
      name: 'opencode',
      apiKey: config.OPENCODE_API_KEY,
      model: config.OPENCODE_MODEL,
      endpoint: `${config.OPENCODE_BASE_URL}/v1/chat/completions`,
    });
  }

  if (isZaiLlmConfigured() && config.ZAI_API_KEY && config.ZAI_MODEL) {
    providers.push({
      name: 'zai',
      apiKey: config.ZAI_API_KEY,
      model: config.ZAI_MODEL,
      endpoint: resolveZaiChatCompletionsUrl(config.ZAI_API_URL),
      extraBody: { thinking: { type: 'disabled' } },
    });
  }

  return providers;
}

/** Reject empty, tiny, or copy-paste-of-the-commit-title LLM output. */
export function isUsableChangelogSummary(content: string, commit: GitHubCommit): boolean {
  const text = content.trim();
  if (text.length < MIN_USABLE_SUMMARY_CHARS) return false;
  const parsed = parseConventionalCommit(commit.title);
  const lower = text.toLowerCase();
  if (lower === parsed.subject.toLowerCase()) return false;
  if (lower === commit.title.trim().toLowerCase()) return false;
  return true;
}

/** In-memory cache keyed by commit SHA. Commits are immutable → no expiry. */
const summaryCache = new Map<string, string>();

/**
 * System prompt for customer-facing changelog prose.
 * Exported so unit tests can pin product-model rules (hosted SaaS, not self-host).
 */
export const CHANGELOG_SYSTEM_PROMPT = [
  'You write concise, customer-facing release notes for SkyPanel / GVPS Cloud — a hosted multi-tenant VPS and shared-hosting reseller platform.',
  'Customers use the website and customer portal to buy and manage VPS, hosting, billing, and support. They do NOT install, deploy, containerize, or self-host SkyPanel software.',
  'Given a git commit, write 1–3 sentences (around 40–60 words) explaining what changed for a customer using the hosted service.',
  'Rules:',
  '- Plain English, no markdown, no bullet points, no headers.',
  '- Focus on the user-visible impact, not the implementation detail.',
  '- Never mention commit SHAs, file paths, or library names unless essential.',
  '- Use the active voice and present tense ("Adds", "Fixes", "Improves").',
  '- If the commit is routine maintenance with no user impact, say so in one short sentence.',
  '- Do not prefix with the commit type; just describe the change.',
  '- Internal/ops/infra only (Docker, deploy scripts, CI, packaging, local dev tooling, server packaging, operator docs): NEVER imply customers can install, run, containerize, or scale the platform themselves, or bring their own Postgres/Redis for SkyPanel. Frame as how we operate the hosted service, platform reliability, or say it has no customer-visible impact.',
  '- Never invent product features (self-hosting, on-prem install, BYO databases for customers, etc.) that the commit does not ship as a customer-facing product capability.',
].join('\n');

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string } }>;
}

function buildCommitUserMessage(commit: GitHubCommit): string {
  return [
    `Commit title: ${commit.title}`,
    commit.description ? `Commit body:\n${commit.description}` : 'Commit body: (none)',
    `Author: ${commit.author.name} (@${commit.author.username})`,
    `Date: ${commit.date}`,
  ].join('\n');
}

/**
 * Call a single OpenAI-compatible provider. Throws ChangelogRateLimitError on
 * 429. Returns null on other failures (caller tries the next provider).
 */
async function fetchFromProvider(
  provider: ChangelogLlmProvider,
  commit: GitHubCommit,
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUMMARY_TIMEOUT_MS);

  try {
    const response = await fetch(provider.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${provider.apiKey}`,
        'Accept-Language': 'en-US,en',
      },
      body: JSON.stringify({
        model: provider.model,
        temperature: 0.3,
        messages: [
          { role: 'system', content: CHANGELOG_SYSTEM_PROMPT },
          { role: 'user', content: buildCommitUserMessage(commit) },
        ],
        ...(provider.extraBody ?? {}),
      }),
      signal: controller.signal,
    });

    if (response.status === 429) {
      throw new ChangelogRateLimitError(provider.name, parseRetryAfterMs(response));
    }

    if (!response.ok) {
      console.warn(
        `[changelog] ${provider.name} request failed: ${response.status} ${response.statusText}`,
      );
      return null;
    }

    const data = (await response.json()) as ChatCompletionResponse;
    const content = data.choices?.[0]?.message?.content?.trim();
    return content || null;
  } catch (error) {
    if (error instanceof ChangelogRateLimitError) {
      throw error;
    }
    if (!(error instanceof Error && error.name === 'AbortError')) {
      console.warn(`[changelog] ${provider.name} summary generation failed:`, error);
    } else {
      console.warn(`[changelog] ${provider.name} timed out for ${commit.shortSha}`);
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Try OpenCode first, then Z.AI. Throws ChangelogRateLimitError only when the
 * last remaining provider 429s (so a Z.AI failover can still continue the batch).
 */
async function fetchCommitSummaryFromLlm(commit: GitHubCommit): Promise<string | null> {
  const providers = getChangelogLlmProviders();
  if (providers.length === 0) return null;

  for (let i = 0; i < providers.length; i++) {
    const provider = providers[i];
    const next = providers[i + 1];

    try {
      const content = await fetchFromProvider(provider, commit);
      if (content && isUsableChangelogSummary(content, commit)) {
        return content;
      }
      if (content) {
        console.warn(
          `[changelog] ${provider.name} returned unusable summary for ${commit.shortSha}${next ? `; using ${next.name}` : ''}`,
        );
      } else if (next) {
        console.warn(
          `[changelog] ${provider.name} failed; using ${next.name} for ${commit.shortSha}`,
        );
      }
    } catch (error) {
      if (error instanceof ChangelogRateLimitError) {
        if (next) {
          console.warn(
            `[changelog] ${provider.name} failed (429); using ${next.name} for ${commit.shortSha}`,
          );
          continue;
        }
        throw error;
      }
    }
  }

  return null;
}

/**
 * Generate summaries sequentially with delay. Circuit-breaks the rest of the
 * batch only when every configured provider 429s (OpenCode 429 with Z.AI
 * configured falls through to Z.AI and the batch continues).
 * Exported for unit tests.
 */
export async function generateCommitSummariesBatched(
  commits: GitHubCommit[],
  opts: ChangelogBatchOptions = {},
): Promise<(string | null)[]> {
  const delayMs = Math.max(0, opts.delayMs ?? config.CHANGELOG_LLM_DELAY_MS ?? 750);
  const results: (string | null)[] = [];

  for (let i = 0; i < commits.length; i++) {
    const commit = commits[i];
    const cached = summaryCache.get(commit.sha);
    if (cached) {
      results.push(cached);
      continue;
    }

    let summary: string | null = null;
    try {
      summary = await fetchCommitSummaryFromLlm(commit);
    } catch (error) {
      if (error instanceof ChangelogRateLimitError) {
        if (error.retryAfterMs) {
          await sleep(error.retryAfterMs);
          try {
            summary = await fetchCommitSummaryFromLlm(commit);
          } catch (retryErr) {
            if (retryErr instanceof ChangelogRateLimitError) {
              summary = null;
            }
          }
        }

        if (!summary) {
          results.push(null);
          console.warn(
            `[changelog] ${error.provider} rate limited after ${i}/${commits.length} commits; remaining will retry next sync`,
          );
          while (results.length < commits.length) {
            results.push(null);
          }
          return results;
        }
      }
    }

    if (summary) {
      summaryCache.set(commit.sha, summary);
    }
    results.push(summary);

    if (i < commits.length - 1) {
      await sleep(delayMs);
    }
  }

  return results;
}

/** Clear the in-memory summary cache (admin refresh parity). */
export function clearChangelogCache(): void {
  summaryCache.clear();
}

// ─── Database persistence (source of truth for the /changelog page) ───────────

interface ChangelogEntryRow {
  sha: string;
  short_sha: string;
  raw_title: string;
  type: string | null;
  type_label: string;
  scope: string | null;
  subject: string;
  body: string;
  summary: string;
  summary_source: 'ai' | 'fallback';
  author_name: string;
  author_username: string;
  author_avatar_url: string;
  commit_date: string;
}

/**
 * Read pre-computed changelog entries from the database (the fast path for
 * GET /changelog — no GitHub/LLM calls). Returns entries newest-first.
 */
export async function getChangelogEntriesFromDb(limit: number): Promise<ChangelogEntry[]> {
  const result = await query(
    `SELECT sha, short_sha, raw_title, type, type_label, scope, subject,
            body, summary, summary_source, author_name, author_username,
            author_avatar_url, commit_date
     FROM changelog_entries
     ORDER BY commit_date DESC
     LIMIT $1`,
    [limit],
  );

  return (result.rows || []).map((row) => ({
    sha: row.sha,
    shortSha: row.short_sha,
    rawTitle: row.raw_title,
    type: row.type,
    typeLabel: row.type_label,
    scope: row.scope,
    subject: row.subject,
    body: row.body,
    summary: row.summary,
    summarySource: row.summary_source,
    date: row.commit_date,
    author: {
      name: row.author_name,
      username: row.author_username,
      avatarUrl: row.author_avatar_url,
    },
  }));
}

/**
 * Persist a changelog entry to the database.
 *
 * Conflict policy: an AI summary always wins over a fallback, and an existing
 * AI summary is never overwritten. This means a commit that was temporarily
 * stored as 'fallback' (LLM was down) gets upgraded to 'ai' the moment the LLM
 * succeeds on a later sync tick — self-healing, no manual intervention.
 */
export async function saveChangelogEntryToDb(entry: ChangelogEntry): Promise<void> {
  await query(
    `INSERT INTO changelog_entries
       (sha, short_sha, raw_title, type, type_label, scope, subject, body,
        summary, summary_source, author_name, author_username,
        author_avatar_url, commit_date)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT (sha) DO UPDATE SET
       summary        = EXCLUDED.summary,
       summary_source = EXCLUDED.summary_source,
       updated_at     = NOW()
     WHERE changelog_entries.summary_source = 'fallback'
       AND EXCLUDED.summary_source = 'ai'`,
    [
      entry.sha,
      entry.shortSha,
      entry.rawTitle,
      entry.type,
      entry.typeLabel,
      entry.scope,
      entry.subject,
      entry.body,
      entry.summary,
      entry.summarySource,
      entry.author.name,
      entry.author.username,
      entry.author.avatarUrl,
      entry.date,
    ],
  );
}

/**
 * Force-overwrite a stored summary (operator content fix).
 * Unlike saveChangelogEntryToDb, this always updates — used to correct bad AI copy
 * without weakening the normal fallback→AI insert policy.
 *
 * Accepts full SHA or short_sha (7+ chars). Returns true when a row was updated.
 */
export async function overwriteChangelogSummary(
  sha: string,
  summary: string,
): Promise<boolean> {
  const trimmedSha = String(sha ?? '').trim();
  const trimmedSummary = String(summary ?? '').trim();
  if (!trimmedSha || !trimmedSummary) {
    throw new Error('sha and summary are required');
  }

  const result = await query(
    `UPDATE changelog_entries
     SET summary = $2, updated_at = NOW()
     WHERE sha = $1
        OR short_sha = $1
        OR sha LIKE $1 || '%'
     RETURNING sha`,
    [trimmedSha, trimmedSummary],
  );

  const updatedSha = result.rows?.[0]?.sha as string | undefined;
  if (updatedSha) {
    summaryCache.delete(updatedSha);
    return true;
  }
  return false;
}

/**
 * Check which of the given SHAs are already stored in the database.
 * Used by the sync job to skip already-summarized commits.
 */
export async function findExistingChangelogShas(shas: string[]): Promise<Set<string>> {
  if (shas.length === 0) return new Set();
  const result = await query(
    `SELECT sha FROM changelog_entries WHERE sha = ANY($1)`,
    [shas],
  );
  return new Set((result.rows || []).map((r) => r.sha));
}

/**
 * Insert GitHub commits that are not yet in `changelog_entries` as deterministic
 * fallbacks. Does not call an LLM — used by the sync job (persist-first) and by
 * GET /api/changelog so new pushes appear even when summarization is stuck.
 * Returns the commits that were inserted (newest-first, same order as input).
 */
export async function persistMissingCommitsAsFallback(
  commits: GitHubCommit[],
): Promise<GitHubCommit[]> {
  if (commits.length === 0) return [];
  const existing = await findExistingChangelogShas(commits.map((c) => c.sha));
  const missing = commits.filter((c) => !existing.has(c.sha));
  if (missing.length === 0) return [];

  const entries = await buildChangelogEntries(missing, { useAi: false });
  await Promise.allSettled(entries.map((entry) => saveChangelogEntryToDb(entry)));
  return missing;
}

/**
 * Retrieve stored entries whose summary is still 'fallback' (LLM hadn't
 * succeeded when they were first saved). The sync job retries these every tick
 * so a transient LLM failure doesn't leave a commit without AI context forever.
 * Newest-first so recent commits are prioritized for upgrade.
 */
export async function getStoredFallbackEntries(limit: number): Promise<ChangelogEntry[]> {
  const result = await query(
    `SELECT sha, short_sha, raw_title, type, type_label, scope, subject,
            body, summary, summary_source, author_name, author_username,
            author_avatar_url, commit_date
     FROM changelog_entries
     WHERE summary_source = 'fallback'
     ORDER BY commit_date DESC
     LIMIT $1`,
    [limit],
  );

  return (result.rows || []).map((row: ChangelogEntryRow) => ({
    sha: row.sha,
    shortSha: row.short_sha,
    rawTitle: row.raw_title,
    type: row.type,
    typeLabel: row.type_label,
    scope: row.scope,
    subject: row.subject,
    body: row.body,
    summary: row.summary,
    summarySource: row.summary_source,
    date: row.commit_date,
    author: {
      name: row.author_name,
      username: row.author_username,
      avatarUrl: row.author_avatar_url,
    },
  }));
}

// ─── Orchestrator ─────────────────────────────────────────────────────────────

/**
 * Build enriched changelog entries from raw GitHub commits.
 *
 * Each commit is always conventional-commit-parsed. When `useAi` is true and an
 * API key is configured, an LLM summary is generated (and cached by SHA). Any
 * commit whose AI summary is unavailable falls back to the commit body, then the
 * subject.
 */
export async function buildChangelogEntries(
  commits: GitHubCommit[],
  opts: { useAi?: boolean; batch?: ChangelogBatchOptions } = {},
): Promise<ChangelogEntry[]> {
  const useAi = opts.useAi ?? true;

  const summaries = useAi
    ? await generateCommitSummariesBatched(commits, opts.batch)
    : commits.map(() => null);

  return commits.map((commit, i) => {
    const parsed = parseConventionalCommit(commit.title);
    const aiSummary = summaries[i] ?? null;

    let summary: string;
    let summarySource: 'ai' | 'fallback';
    if (aiSummary) {
      summary = aiSummary;
      summarySource = 'ai';
    } else {
      summary = commit.description?.trim() || parsed.subject;
      summarySource = 'fallback';
    }

    return {
      sha: commit.sha,
      shortSha: commit.shortSha,
      rawTitle: commit.title,
      type: parsed.type,
      typeLabel: parsed.typeLabel,
      scope: parsed.scope,
      subject: parsed.subject,
      body: commit.description,
      summary,
      summarySource,
      date: commit.date,
      author: commit.author,
    };
  });
}
