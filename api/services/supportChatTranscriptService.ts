/**
 * Server-owned support-chat transcripts.
 *
 * Keyed by the anonymous support-chat session cookie so the client cannot
 * inject fabricated assistant turns into the model prompt or escalate body.
 * Redis when REDIS_URL is set; in-process Map with TTL otherwise (dev only).
 */
import Redis from 'ioredis';
import { config } from '../config/index.js';
import type { ChatMessage } from './supportChatService.js';
import { normalizeChatHistory } from './supportChatService.js';

const REDIS_KEY_PREFIX = 'support-chat:tx:';
const TRANSCRIPT_TTL_SEC = 7 * 24 * 60 * 60;
const MEMORY_TTL_MS = TRANSCRIPT_TTL_SEC * 1000;

interface MemoryEntry {
  messages: ChatMessage[];
  expiresAt: number;
}

const memoryStore = new Map<string, MemoryEntry>();

let redisClient: Redis | null = null;
let redisInitAttempted = false;
let redisAvailable = false;

async function getRedis(): Promise<Redis | null> {
  if (redisInitAttempted) {
    return redisAvailable ? redisClient : null;
  }
  redisInitAttempted = true;

  const redisUrl = config.REDIS_URL;
  if (!redisUrl) {
    redisAvailable = false;
    return null;
  }

  try {
    const client = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      connectTimeout: 5000,
      retryStrategy: (times: number) => (times > 2 ? null : Math.min(times * 200, 1000)),
    });
    client.on('error', () => {
      redisAvailable = false;
    });
    await client.connect();
    redisClient = client;
    redisAvailable = true;
    return client;
  } catch (err) {
    console.warn('[SupportChatTranscript] Redis unavailable, using memory store:', err);
    redisAvailable = false;
    redisClient = null;
    return null;
  }
}

function memoryGet(sessionId: string): ChatMessage[] {
  const entry = memoryStore.get(sessionId);
  if (!entry) return [];
  if (Date.now() > entry.expiresAt) {
    memoryStore.delete(sessionId);
    return [];
  }
  return entry.messages.map((m) => ({ role: m.role, content: m.content }));
}

function memorySet(sessionId: string, messages: ChatMessage[]): void {
  memoryStore.set(sessionId, {
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
    expiresAt: Date.now() + MEMORY_TTL_MS,
  });
}

function memoryClear(sessionId: string): void {
  memoryStore.delete(sessionId);
}

function redisKey(sessionId: string): string {
  return `${REDIS_KEY_PREFIX}${sessionId}`;
}

/**
 * Load the server transcript for a session (already normalized shape).
 */
export async function getSupportChatTranscript(
  sessionId: string,
): Promise<ChatMessage[]> {
  if (!sessionId) return [];

  const redis = await getRedis();
  if (redis) {
    try {
      const raw = await redis.get(redisKey(sessionId));
      if (!raw) return [];
      const parsed = JSON.parse(raw) as ChatMessage[];
      if (!Array.isArray(parsed)) return [];
      return normalizeChatHistory(parsed);
    } catch (err) {
      console.warn('[SupportChatTranscript] Redis get failed:', err);
      return memoryGet(sessionId);
    }
  }

  return normalizeChatHistory(memoryGet(sessionId));
}

/**
 * Persist transcript (normalized + capped).
 */
export async function setSupportChatTranscript(
  sessionId: string,
  messages: ChatMessage[],
): Promise<void> {
  if (!sessionId) return;
  const normalized = normalizeChatHistory(messages);

  const redis = await getRedis();
  if (redis) {
    try {
      await redis.set(
        redisKey(sessionId),
        JSON.stringify(normalized),
        'EX',
        TRANSCRIPT_TTL_SEC,
      );
      return;
    } catch (err) {
      console.warn('[SupportChatTranscript] Redis set failed:', err);
    }
  }

  memorySet(sessionId, normalized);
}

/**
 * Append a user turn, then return the full history for the model.
 */
export async function appendUserMessage(
  sessionId: string,
  content: string,
): Promise<ChatMessage[]> {
  const history = await getSupportChatTranscript(sessionId);
  history.push({ role: 'user', content: content.trim().slice(0, 4000) });
  const next = normalizeChatHistory(history);
  await setSupportChatTranscript(sessionId, next);
  return next;
}

/**
 * Append a server-generated assistant turn.
 */
export async function appendAssistantMessage(
  sessionId: string,
  content: string,
): Promise<ChatMessage[]> {
  const history = await getSupportChatTranscript(sessionId);
  const trimmed = content.trim().slice(0, 4000);
  if (trimmed) {
    history.push({ role: 'assistant', content: trimmed });
  }
  const next = normalizeChatHistory(history);
  await setSupportChatTranscript(sessionId, next);
  return next;
}

export async function clearSupportChatTranscript(
  sessionId: string,
): Promise<void> {
  if (!sessionId) return;
  const redis = await getRedis();
  if (redis) {
    try {
      await redis.del(redisKey(sessionId));
    } catch {
      // ignore
    }
  }
  memoryClear(sessionId);
}

/** Test helper */
export function resetSupportChatTranscriptStoreForTests(): void {
  memoryStore.clear();
  redisInitAttempted = false;
  redisAvailable = false;
  if (redisClient) {
    try {
      redisClient.disconnect();
    } catch {
      // ignore
    }
  }
  redisClient = null;
}
