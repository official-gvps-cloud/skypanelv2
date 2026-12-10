/**
 * Unit tests for SupportChatToggleService (admin runtime toggle + public hot path).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const dbCalls: { text: string; params?: unknown[] }[] = [];
let selectEnabled: boolean | null = true;

vi.mock('../../api/lib/database.js', () => ({
  query: async (text: string, params?: unknown[]) => {
    dbCalls.push({ text, params });
    const normalized = text.replace(/\s+/g, ' ').trim();
    if (/^SELECT enabled FROM platform_integrations/i.test(normalized)) {
      if (selectEnabled === null) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [{ enabled: selectEnabled }], rowCount: 1 };
    }
    if (/^INSERT INTO platform_integrations/i.test(normalized)) {
      return { rows: [], rowCount: 0 };
    }
    if (/^UPDATE platform_integrations/i.test(normalized)) {
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  },
}));

const logActivityMock = vi.fn(async () => undefined);
vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: (...args: unknown[]) => logActivityMock(...args),
}));

import { SupportChatToggleService } from '../../api/services/supportChatToggle.js';

const ORIGINAL = {
  ZAI_API_KEY: process.env.ZAI_API_KEY,
  ZAI_API_URL: process.env.ZAI_API_URL,
  ZAI_MODEL: process.env.ZAI_MODEL,
};

function setZaiEnv(opts: {
  key?: string | undefined;
  url?: string | undefined;
  model?: string | undefined;
}) {
  if (opts.key === undefined) delete process.env.ZAI_API_KEY;
  else process.env.ZAI_API_KEY = opts.key;

  if (opts.url === undefined) delete process.env.ZAI_API_URL;
  else process.env.ZAI_API_URL = opts.url;

  if (opts.model === undefined) delete process.env.ZAI_MODEL;
  else process.env.ZAI_MODEL = opts.model;
}

function setConfiguredZai() {
  setZaiEnv({
    key: 'test-zai-key',
    url: 'https://api.z.ai/api/paas/v4',
    model: 'glm-4.7',
  });
}

beforeEach(() => {
  dbCalls.length = 0;
  selectEnabled = true;
  logActivityMock.mockClear();
  setConfiguredZai();
});

afterEach(() => {
  if (ORIGINAL.ZAI_API_KEY === undefined) delete process.env.ZAI_API_KEY;
  else process.env.ZAI_API_KEY = ORIGINAL.ZAI_API_KEY;
  if (ORIGINAL.ZAI_API_URL === undefined) delete process.env.ZAI_API_URL;
  else process.env.ZAI_API_URL = ORIGINAL.ZAI_API_URL;
  if (ORIGINAL.ZAI_MODEL === undefined) delete process.env.ZAI_MODEL;
  else process.env.ZAI_MODEL = ORIGINAL.ZAI_MODEL;
});

describe('SupportChatToggleService.isEffectivelyEnabled', () => {
  it('returns true when Z.AI env is set and runtime row is enabled', async () => {
    selectEnabled = true;
    await expect(SupportChatToggleService.isEffectivelyEnabled()).resolves.toBe(true);
  });

  it('returns false when runtime row is disabled', async () => {
    selectEnabled = false;
    await expect(SupportChatToggleService.isEffectivelyEnabled()).resolves.toBe(false);
  });

  it('returns false when the integration row is missing', async () => {
    selectEnabled = null;
    await expect(SupportChatToggleService.isEffectivelyEnabled()).resolves.toBe(false);
  });

  it('returns false when ZAI_API_KEY is missing', async () => {
    setZaiEnv({
      key: undefined,
      url: 'https://api.z.ai/api/paas/v4',
      model: 'glm-4.7',
    });
    await expect(SupportChatToggleService.isEffectivelyEnabled()).resolves.toBe(false);
    expect(dbCalls.some((c) => /SELECT/i.test(c.text))).toBe(false);
  });

  it('returns false when ZAI_MODEL is missing', async () => {
    setZaiEnv({
      key: 'test-zai-key',
      url: 'https://api.z.ai/api/paas/v4',
      model: undefined,
    });
    await expect(SupportChatToggleService.isEffectivelyEnabled()).resolves.toBe(false);
    expect(dbCalls.some((c) => /SELECT/i.test(c.text))).toBe(false);
  });

  it('is SELECT-only (no INSERT/UPDATE on the public hot path)', async () => {
    selectEnabled = true;
    await SupportChatToggleService.isEffectivelyEnabled();
    expect(dbCalls.length).toBe(1);
    expect(dbCalls[0].text).toMatch(/SELECT enabled FROM platform_integrations/i);
    expect(dbCalls.some((c) => /INSERT/i.test(c.text))).toBe(false);
    expect(dbCalls.some((c) => /UPDATE/i.test(c.text))).toBe(false);
  });
});

describe('SupportChatToggleService.getStatus', () => {
  it('ensures the row then returns effectiveEnabled from env + runtime', async () => {
    selectEnabled = true;
    const status = await SupportChatToggleService.getStatus();
    expect(status.envConfigured).toBe(true);
    expect(status.hardEnabled).toBe(true);
    expect(status.runtimeEnabled).toBe(true);
    expect(status.effectiveEnabled).toBe(true);
    expect(status.missingEnv).toEqual([]);
    expect(dbCalls.some((c) => /INSERT INTO platform_integrations/i.test(c.text))).toBe(true);
    expect(dbCalls.some((c) => /SELECT enabled FROM platform_integrations/i.test(c.text))).toBe(
      true,
    );
  });

  it('reports effectiveEnabled false when runtime is off', async () => {
    selectEnabled = false;
    const status = await SupportChatToggleService.getStatus();
    expect(status.runtimeEnabled).toBe(false);
    expect(status.effectiveEnabled).toBe(false);
  });

  it('lists missing env vars when Z.AI is incomplete', async () => {
    setZaiEnv({ key: undefined, url: undefined, model: undefined });
    const status = await SupportChatToggleService.getStatus();
    expect(status.envConfigured).toBe(false);
    expect(status.hardEnabled).toBe(false);
    expect(status.effectiveEnabled).toBe(false);
    expect(status.missingEnv).toContain('ZAI_API_KEY');
    expect(status.missingEnv).toContain('ZAI_MODEL');
  });
});

describe('SupportChatToggleService.setRuntimeEnabled', () => {
  it('refuses enable when env is incomplete', async () => {
    setZaiEnv({ key: undefined, url: undefined, model: undefined });
    await expect(
      SupportChatToggleService.setRuntimeEnabled(true, '11111111-1111-1111-1111-111111111111'),
    ).rejects.toThrow(/missing env vars/i);
    expect(dbCalls.some((c) => /UPDATE/i.test(c.text))).toBe(false);
  });

  it('updates the row and logs activity when disabling', async () => {
    await SupportChatToggleService.setRuntimeEnabled(
      false,
      '11111111-1111-1111-1111-111111111111',
    );
    expect(dbCalls.some((c) => /UPDATE platform_integrations/i.test(c.text))).toBe(true);
    const update = dbCalls.find((c) => /UPDATE platform_integrations/i.test(c.text));
    expect(update?.params?.[0]).toBe(false);
    expect(logActivityMock).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'support_chat.runtime_toggle',
        entityId: 'support_chat',
        metadata: expect.objectContaining({ enabled: false }),
      }),
    );
  });
});
