/**
 * Unit tests for client-side support chat session persistence (localStorage).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SUPPORT_CHAT_SESSION_KEY,
  SUPPORT_CHAT_SESSION_TTL_MS,
  SUPPORT_CHAT_SESSION_VERSION,
  clearSupportChatSession,
  readSupportChatSession,
  trimMessagesForStorage,
  writeSupportChatSession,
  type SupportChatMessage,
  type SupportChatSession,
} from '../../src/hooks/useSupportChat';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

const sampleMessages: SupportChatMessage[] = [
  { id: '1', role: 'user', content: 'How do I create a VPS?' },
  {
    id: '2',
    role: 'assistant',
    content: 'Open the VPS page and choose a plan.',
    sources: [
      {
        type: 'pricing',
        title: 'VPS pricing',
        url: '/pricing',
        snippet: 'Create…',
      },
    ],
  },
];

describe('trimMessagesForStorage', () => {
  it('keeps the last N messages', () => {
    const many: SupportChatMessage[] = Array.from({ length: 25 }, (_, i) => ({
      id: String(i),
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `msg ${i}`,
    }));
    const trimmed = trimMessagesForStorage(many, 20);
    expect(trimmed).toHaveLength(20);
    expect(trimmed[0].content).toBe('msg 5');
    expect(trimmed[19].content).toBe('msg 24');
  });

  it('drops empty assistant stubs', () => {
    const input: SupportChatMessage[] = [
      { id: '1', role: 'user', content: 'hi' },
      { id: '2', role: 'assistant', content: '' },
      { id: '3', role: 'assistant', content: '  ' },
      { id: '4', role: 'assistant', content: 'hello' },
    ];
    expect(trimMessagesForStorage(input)).toEqual([
      { id: '1', role: 'user', content: 'hi' },
      { id: '4', role: 'assistant', content: 'hello' },
    ]);
  });

  it('preserves sources on assistant messages', () => {
    const trimmed = trimMessagesForStorage(sampleMessages);
    expect(trimmed[1].sources).toEqual(sampleMessages[1].sources);
  });
});

describe('support chat session localStorage', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('round-trips a session', () => {
    const session: SupportChatSession = {
      v: SUPPORT_CHAT_SESSION_VERSION,
      messages: sampleMessages,
      open: true,
      suggestEscalate: true,
      updatedAt: Date.now(),
    };
    writeSupportChatSession(session);
    const loaded = readSupportChatSession();
    expect(loaded).not.toBeNull();
    expect(loaded!.v).toBe(SUPPORT_CHAT_SESSION_VERSION);
    expect(loaded!.open).toBe(true);
    expect(loaded!.suggestEscalate).toBe(true);
    expect(loaded!.messages).toHaveLength(2);
    expect(loaded!.messages[0].content).toBe('How do I create a VPS?');
    expect(loaded!.messages[1].sources?.[0].url).toBe('/pricing');
  });

  it('returns null and clears corrupt JSON', () => {
    localStorage.setItem(SUPPORT_CHAT_SESSION_KEY, '{not-json');
    expect(readSupportChatSession()).toBeNull();
    expect(localStorage.getItem(SUPPORT_CHAT_SESSION_KEY)).toBeNull();
  });

  it('rejects missing version or invalid messages shape', () => {
    localStorage.setItem(
      SUPPORT_CHAT_SESSION_KEY,
      JSON.stringify({ messages: [], updatedAt: Date.now() }),
    );
    expect(readSupportChatSession()).toBeNull();

    localStorage.setItem(
      SUPPORT_CHAT_SESSION_KEY,
      JSON.stringify({
        v: SUPPORT_CHAT_SESSION_VERSION,
        messages: 'nope',
        updatedAt: Date.now(),
      }),
    );
    expect(readSupportChatSession()).toBeNull();
  });

  it('expires sessions past TTL', () => {
    writeSupportChatSession({
      v: SUPPORT_CHAT_SESSION_VERSION,
      messages: sampleMessages,
      open: false,
      updatedAt: Date.now() - SUPPORT_CHAT_SESSION_TTL_MS - 1,
    });
    // writeSupportChatSession overwrites updatedAt with session.updatedAt || Date.now()
    // so plant an expired blob directly
    localStorage.setItem(
      SUPPORT_CHAT_SESSION_KEY,
      JSON.stringify({
        v: SUPPORT_CHAT_SESSION_VERSION,
        messages: sampleMessages,
        open: false,
        updatedAt: Date.now() - SUPPORT_CHAT_SESSION_TTL_MS - 1000,
      }),
    );
    expect(readSupportChatSession()).toBeNull();
    expect(localStorage.getItem(SUPPORT_CHAT_SESSION_KEY)).toBeNull();
  });

  it('filters invalid message entries on read', () => {
    localStorage.setItem(
      SUPPORT_CHAT_SESSION_KEY,
      JSON.stringify({
        v: SUPPORT_CHAT_SESSION_VERSION,
        messages: [
          { id: '1', role: 'user', content: 'ok' },
          { id: '2', role: 'system', content: 'bad' },
          { role: 'user', content: 'no id' },
          { id: '3', role: 'assistant', content: 'fine' },
        ],
        updatedAt: Date.now(),
      }),
    );
    const loaded = readSupportChatSession();
    expect(loaded?.messages.map((m) => m.id)).toEqual(['1', '3']);
  });

  it('clearSupportChatSession removes the key', () => {
    writeSupportChatSession({
      v: SUPPORT_CHAT_SESSION_VERSION,
      messages: sampleMessages,
      updatedAt: Date.now(),
    });
    clearSupportChatSession();
    expect(localStorage.getItem(SUPPORT_CHAT_SESSION_KEY)).toBeNull();
    expect(readSupportChatSession()).toBeNull();
  });

  it('write fails soft when setItem throws', () => {
    const storage = createMemoryStorage();
    storage.setItem = () => {
      throw new Error('quota');
    };
    vi.stubGlobal('localStorage', storage);
    expect(() =>
      writeSupportChatSession({
        v: SUPPORT_CHAT_SESSION_VERSION,
        messages: sampleMessages,
        updatedAt: Date.now(),
      }),
    ).not.toThrow();
  });
});
