// Changelog entry types (mirrors api/services/changelogService.ts ChangelogEntry)

export interface ChangelogAuthor {
  name: string;
  username: string;
  avatarUrl: string;
}

export interface ChangelogEntry {
  sha: string;
  shortSha: string;
  rawTitle: string;
  type: string | null;
  typeLabel: string;
  scope: string | null;
  subject: string;
  body: string;
  /** AI-generated prose, or a deterministic fallback. */
  summary: string;
  /** Whether `summary` came from the LLM or the fallback parser. */
  summarySource: 'ai' | 'fallback';
  date: string;
  author: ChangelogAuthor;
}

export interface ChangelogResponse {
  entries: ChangelogEntry[];
  generated: boolean;
}
