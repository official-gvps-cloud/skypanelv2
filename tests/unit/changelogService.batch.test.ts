import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GitHubCommit } from '../../api/services/githubService.js';
import {
  buildChangelogEntries,
  clearChangelogCache,
  generateCommitSummariesBatched,
} from '../../api/services/changelogService.js';

function makeCommit(sha: string, title: string): GitHubCommit {
  return {
    sha,
    shortSha: sha.slice(0, 7),
    title,
    description: '',
    date: '2026-01-01T00:00:00Z',
    author: { name: 'Dev', username: 'dev', avatarUrl: '' },
    url: '',
  };
}

function mockLlmResponse(content: string) {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    headers: { get: () => null },
    json: async () => ({
      choices: [{ message: { content } }],
    }),
  };
}

function mockHttpError(status: number, retryAfter?: string) {
  return {
    ok: false,
    status,
    statusText: status === 429 ? 'Too Many Requests' : 'Error',
    headers: { get: () => retryAfter ?? null },
  };
}

function isOpencodeUrl(url: unknown): boolean {
  return String(url).includes('opencode.ai') || String(url).includes('/zen/');
}

function isZaiUrl(url: unknown): boolean {
  return String(url).includes('api.z.ai') || String(url).includes('/paas/v4/');
}

const ORIGINAL = {
  OPENCODE_API_KEY: process.env.OPENCODE_API_KEY,
  OPENCODE_MODEL: process.env.OPENCODE_MODEL,
  OPENCODE_BASE_URL: process.env.OPENCODE_BASE_URL,
  ZAI_API_KEY: process.env.ZAI_API_KEY,
  ZAI_API_URL: process.env.ZAI_API_URL,
  ZAI_MODEL: process.env.ZAI_MODEL,
};

function restoreEnv() {
  for (const [key, value] of Object.entries(ORIGINAL)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function enableOpencode() {
  process.env.OPENCODE_API_KEY = 'test-opencode-key';
  process.env.OPENCODE_MODEL = 'test-opencode-model';
  process.env.OPENCODE_BASE_URL = 'https://opencode.ai/zen';
}

function enableZai() {
  process.env.ZAI_API_KEY = 'test-zai-key';
  process.env.ZAI_API_URL = 'https://api.z.ai/api/paas/v4';
  process.env.ZAI_MODEL = 'glm-4.5-air';
}

function disableZai() {
  delete process.env.ZAI_API_KEY;
  delete process.env.ZAI_MODEL;
}

function disableOpencode() {
  delete process.env.OPENCODE_API_KEY;
  delete process.env.OPENCODE_MODEL;
}

describe('generateCommitSummariesBatched', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    clearChangelogCache();
    enableOpencode();
    disableZai();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    restoreEnv();
  });

  it('calls the LLM sequentially with delay between commits', async () => {
    const callTimes: number[] = [];
    fetchMock.mockImplementation(async () => {
      callTimes.push(Date.now());
      return mockLlmResponse('Summary text that is long enough.');
    });

    const commits = [makeCommit('sha-a', 'feat: one'), makeCommit('sha-b', 'fix: two')];
    const results = await generateCommitSummariesBatched(commits, { delayMs: 50 });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(results).toEqual([
      'Summary text that is long enough.',
      'Summary text that is long enough.',
    ]);
    expect(callTimes[1] - callTimes[0]).toBeGreaterThanOrEqual(40);
  });

  it('stops the batch on 429 and leaves remaining commits null when ZAI is unset', async () => {
    fetchMock
      .mockResolvedValueOnce(mockLlmResponse('First ok summary that is long enough.'))
      .mockResolvedValueOnce(mockHttpError(429));

    const commits = [
      makeCommit('sha-1', 'feat: first'),
      makeCommit('sha-2', 'feat: second'),
      makeCommit('sha-3', 'feat: third'),
    ];

    const results = await generateCommitSummariesBatched(commits, { delayMs: 0 });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(results).toEqual(['First ok summary that is long enough.', null, null]);
  });

  it('retries once after Retry-After then continues when retry succeeds', async () => {
    fetchMock
      .mockResolvedValueOnce(mockHttpError(429, '1'))
      .mockResolvedValueOnce(mockLlmResponse('Recovered summary that is long enough.'))
      .mockResolvedValueOnce(mockLlmResponse('Second summary that is long enough.'));

    const commits = [makeCommit('sha-r1', 'feat: retry'), makeCommit('sha-r2', 'fix: after')];
    const results = await generateCommitSummariesBatched(commits, { delayMs: 0 });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(results).toEqual([
      'Recovered summary that is long enough.',
      'Second summary that is long enough.',
    ]);
  });

  it('buildChangelogEntries marks early successes as ai when later commits 429', async () => {
    fetchMock
      .mockResolvedValueOnce(mockLlmResponse('AI summary for first that is long enough.'))
      .mockResolvedValueOnce(mockHttpError(429));

    const commits = [makeCommit('sha-ok', 'feat: ships'), makeCommit('sha-no', 'fix: blocked')];
    const entries = await buildChangelogEntries(commits, { useAi: true, batch: { delayMs: 0 } });

    expect(entries[0].summarySource).toBe('ai');
    expect(entries[0].summary).toBe('AI summary for first that is long enough.');
    expect(entries[1].summarySource).toBe('fallback');
  });
});

describe('changelog LLM OpenCode → ZAI failover', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    clearChangelogCache();
    enableOpencode();
    enableZai();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    restoreEnv();
  });

  it('does not call ZAI when OpenCode returns usable prose', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (isOpencodeUrl(url)) return mockLlmResponse('Adds App Platform SSH keys at create time for customers.');
      throw new Error(`unexpected URL ${url}`);
    });

    const results = await generateCommitSummariesBatched(
      [makeCommit('sha-ok', 'feat(app-platform): add ssh keys')],
      { delayMs: 0 },
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(isOpencodeUrl(fetchMock.mock.calls[0][0])).toBe(true);
    expect(results[0]).toMatch(/App Platform SSH keys/);
  });

  it('fails over to ZAI when OpenCode returns 500', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (isOpencodeUrl(url)) return mockHttpError(500);
      if (isZaiUrl(url)) return mockLlmResponse('Improves App Platform create so customers can set a root password.');
      throw new Error(`unexpected URL ${url}`);
    });

    const results = await generateCommitSummariesBatched(
      [makeCommit('sha-500', 'feat(app-platform): add root password')],
      { delayMs: 0 },
    );

    expect(fetchMock.mock.calls.some(([url]) => isOpencodeUrl(url))).toBe(true);
    expect(fetchMock.mock.calls.some(([url]) => isZaiUrl(url))).toBe(true);
    expect(results[0]).toMatch(/root password/);
  });

  it('fails over to ZAI when OpenCode returns empty content', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (isOpencodeUrl(url)) return mockLlmResponse('   ');
      if (isZaiUrl(url)) return mockLlmResponse('Fixes the dashboard fleet tabs so hidden tabs no longer leave gaps.');
      throw new Error(`unexpected URL ${url}`);
    });

    const results = await generateCommitSummariesBatched(
      [makeCommit('sha-empty', 'style(dashboard): align fleet tabs')],
      { delayMs: 0 },
    );

    expect(results[0]).toMatch(/fleet tabs/);
  });

  it('fails over to ZAI when OpenCode returns a copy of the commit title', async () => {
    const title = 'feat(app-platform): add customer root password and SSH keys at create';
    fetchMock.mockImplementation(async (url: string) => {
      if (isOpencodeUrl(url)) return mockLlmResponse(title);
      if (isZaiUrl(url)) {
        return mockLlmResponse(
          'When creating an App Platform instance, you can now set a root password and add SSH keys.',
        );
      }
      throw new Error(`unexpected URL ${url}`);
    });

    const results = await generateCommitSummariesBatched([makeCommit('sha-dup', title)], {
      delayMs: 0,
    });

    expect(results[0]).toMatch(/App Platform instance/);
  });

  it('continues the batch when OpenCode 429s and ZAI succeeds', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (isOpencodeUrl(url)) return mockHttpError(429);
      if (isZaiUrl(url)) return mockLlmResponse('Improves changelog failover so new commits still get AI summaries.');
      throw new Error(`unexpected URL ${url}`);
    });

    const commits = [
      makeCommit('sha-1', 'feat: first'),
      makeCommit('sha-2', 'feat: second'),
      makeCommit('sha-3', 'feat: third'),
    ];
    const results = await generateCommitSummariesBatched(commits, { delayMs: 0 });

    expect(results).toEqual([
      'Improves changelog failover so new commits still get AI summaries.',
      'Improves changelog failover so new commits still get AI summaries.',
      'Improves changelog failover so new commits still get AI summaries.',
    ]);
    expect(fetchMock.mock.calls.filter(([url]) => isZaiUrl(url))).toHaveLength(3);
  });

  it('posts ZAI completions with thinking disabled', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (isOpencodeUrl(url)) return mockHttpError(500);
      if (isZaiUrl(url)) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        expect(body.thinking).toEqual({ type: 'disabled' });
        expect(body.model).toBe('glm-4.5-air');
        expect(String(url)).toMatch(/\/chat\/completions$/);
        return mockLlmResponse('Adds a ZAI failover for changelog summaries when OpenCode is down.');
      }
      throw new Error(`unexpected URL ${url}`);
    });

    await generateCommitSummariesBatched(
      [makeCommit('sha-body', 'feat(changelog): zai failover')],
      { delayMs: 0 },
    );
  });

  it('marks entries fallback when both providers fail', async () => {
    fetchMock.mockImplementation(async () => mockHttpError(500));

    const entries = await buildChangelogEntries(
      [makeCommit('sha-both', 'feat: both providers down')],
      { useAi: true, batch: { delayMs: 0 } },
    );

    expect(entries[0].summarySource).toBe('fallback');
    expect(entries[0].summary).toBe('both providers down');
  });
});

describe('changelog LLM ZAI-only', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    clearChangelogCache();
    disableOpencode();
    enableZai();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    restoreEnv();
  });

  it('uses ZAI when OpenCode is not configured', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (isZaiUrl(url)) return mockLlmResponse('Adds ZAI-only changelog summaries when OpenCode keys are unset.');
      throw new Error(`unexpected URL ${url}`);
    });

    const results = await generateCommitSummariesBatched(
      [makeCommit('sha-zai', 'feat(changelog): zai only')],
      { delayMs: 0 },
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(isZaiUrl(fetchMock.mock.calls[0][0])).toBe(true);
    expect(results[0]).toMatch(/ZAI-only/);
  });
});
