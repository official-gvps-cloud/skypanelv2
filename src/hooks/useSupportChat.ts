/**
 * Client hook for the Z.AI-backed support chat (HTTP + SSE).
 *
 * Conversation state is persisted to localStorage so hard reloads keep context.
 * Guest escalate handoff still uses sessionStorage (see SUPPORT_CHAT_HANDOFF_KEY).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { buildApiUrl } from "@/lib/api";
import { getCsrfTokenFromDocument } from "@/lib/authCookies";

export const SUPPORT_CHAT_HANDOFF_KEY = "supportChatHandoff";
/** Device-local chat transcript (survives hard reload + browser restart). */
export const SUPPORT_CHAT_SESSION_KEY = "supportChatSession";
export const SUPPORT_CHAT_SESSION_VERSION = 2;
/** Drop stale sessions so shared machines do not keep support PII forever. */
export const SUPPORT_CHAT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_STORED_MESSAGES = 20;
const SESSION_PERSIST_DEBOUNCE_MS = 300;

export interface SupportChatSource {
  type: "docs" | "faq" | "pricing";
  title: string;
  url: string;
  snippet: string;
}

export interface SupportPricingCard {
  product: "vps" | "hosting" | "platform";
  name: string;
  price: number;
  billing: "hourly" | "monthly";
  hourlyPrice?: number;
  summary: string;
  features: string[];
  backup?: string;
  url: "/pricing" | "/web-hosting" | "/platform";
}

export interface SupportChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: SupportChatSource[];
  pricing?: SupportPricingCard[];
}

export interface SupportChatSession {
  v: typeof SUPPORT_CHAT_SESSION_VERSION;
  messages: SupportChatMessage[];
  open?: boolean;
  suggestEscalate?: boolean;
  updatedAt: number;
}

export interface SupportChatHandoff {
  subject: string;
  category: string;
  message: string;
  name?: string;
  email?: string;
  /** Original chat turns for post-login ticket escalate */
  messages?: Array<{ role: "user" | "assistant"; content: string }>;
}

type SseEvent =
  | { type: "sources"; sources: SupportChatSource[] }
  | { type: "pricing"; cards: SupportPricingCard[] }
  | { type: "token"; delta: string }
  | { type: "done"; suggestEscalate?: boolean }
  | { type: "error"; message: string };

function authHeaders(): HeadersInit {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  const csrf = getCsrfTokenFromDocument();
  if (csrf) headers["X-CSRF-Token"] = csrf;
  try {
    const orgId = sessionStorage.getItem("skypanel_org_id");
    if (orgId) headers["X-Organization-ID"] = orgId;
  } catch {
    // ignore
  }
  return headers;
}

function parseSseChunk(
  buffer: string,
  onEvent: (event: SseEvent) => void,
): string {
  const parts = buffer.split("\n");
  const rest = parts.pop() ?? "";
  for (const line of parts) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      const parsed = JSON.parse(data) as SseEvent;
      if (parsed && typeof parsed.type === "string") {
        onEvent(parsed);
      }
    } catch {
      // ignore malformed lines
    }
  }
  return rest;
}

function buildHandoffFromMessages(
  messages: SupportChatMessage[],
): SupportChatHandoff {
  const firstUser =
    messages.find((m) => m.role === "user")?.content || "Support request";
  const subject =
    firstUser.length > 80 ? `${firstUser.slice(0, 77).trim()}...` : firstUser;
  const transcript = messages
    .map((m) => `${m.role === "user" ? "Customer" : "Assistant"}: ${m.content}`)
    .join("\n\n");
  return {
    subject,
    category: "support",
    message: [
      "I spoke with the AI support assistant and still need help.",
      "",
      "--- Chat transcript ---",
      transcript.slice(0, 6000),
    ].join("\n"),
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
  };
}

export function writeSupportChatHandoff(messages: SupportChatMessage[]): void {
  try {
    sessionStorage.setItem(
      SUPPORT_CHAT_HANDOFF_KEY,
      JSON.stringify(buildHandoffFromMessages(messages)),
    );
  } catch {
    // ignore quota / private mode
  }
}

export function readSupportChatHandoff(): SupportChatHandoff | null {
  try {
    const raw = sessionStorage.getItem(SUPPORT_CHAT_HANDOFF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SupportChatHandoff;
    if (!parsed || typeof parsed.message !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearSupportChatHandoff(): void {
  try {
    sessionStorage.removeItem(SUPPORT_CHAT_HANDOFF_KEY);
  } catch {
    // ignore
  }
}

function isValidPricingCard(value: unknown): value is SupportPricingCard {
  if (!value || typeof value !== "object") return false;
  const card = value as SupportPricingCard;
  return (
    (card.product === "vps" || card.product === "hosting") &&
    typeof card.name === "string" &&
    typeof card.price === "number" &&
    Number.isFinite(card.price) &&
    (card.billing === "hourly" || card.billing === "monthly") &&
    (card.hourlyPrice === undefined ||
      (typeof card.hourlyPrice === "number" && Number.isFinite(card.hourlyPrice))) &&
    typeof card.summary === "string" &&
    Array.isArray(card.features) &&
    card.features.every((feature) => typeof feature === "string") &&
    (card.backup === undefined || typeof card.backup === "string") &&
    (card.url === "/pricing" || card.url === "/web-hosting")
  );
}

function isValidSource(value: unknown): value is SupportChatSource {
  if (!value || typeof value !== "object") return false;
  const s = value as SupportChatSource;
  return (
    (s.type === "docs" || s.type === "faq" || s.type === "pricing") &&
    typeof s.title === "string" &&
    typeof s.url === "string" &&
    typeof s.snippet === "string"
  );
}

function isValidMessage(value: unknown): value is SupportChatMessage {
  if (!value || typeof value !== "object") return false;
  const m = value as SupportChatMessage;
  if (
    typeof m.id !== "string" ||
    (m.role !== "user" && m.role !== "assistant") ||
    typeof m.content !== "string"
  ) {
    return false;
  }
  if (m.sources !== undefined) {
    if (!Array.isArray(m.sources) || !m.sources.every(isValidSource)) {
      return false;
    }
  }
  if (m.pricing !== undefined) {
    if (!Array.isArray(m.pricing) || !m.pricing.every(isValidPricingCard)) {
      return false;
    }
  }
  return true;
}

/** Keep last N messages; drop empty assistant stubs (in-flight stream shells). */
export function trimMessagesForStorage(
  messages: SupportChatMessage[],
  max = MAX_STORED_MESSAGES,
): SupportChatMessage[] {
  const cleaned = (messages || []).filter((m) => {
    if (!m || (m.role !== "user" && m.role !== "assistant")) return false;
    if (typeof m.content !== "string") return false;
    // Keep non-empty content; allow assistant with sources but empty body only if streaming mid-save
    if (m.role === "assistant" && !m.content.trim()) return false;
    return true;
  });
  return cleaned.slice(-max).map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content.slice(0, 4000),
    ...(m.sources && m.sources.length > 0 ? { sources: m.sources } : {}),
    ...(m.pricing && m.pricing.length > 0
      ? { pricing: m.pricing.slice(0, 8) }
      : {}),
  }));
}

export function writeSupportChatSession(session: SupportChatSession): void {
  try {
    const payload: SupportChatSession = {
      v: SUPPORT_CHAT_SESSION_VERSION,
      messages: trimMessagesForStorage(session.messages),
      open: Boolean(session.open),
      suggestEscalate: Boolean(session.suggestEscalate),
      updatedAt: session.updatedAt || Date.now(),
    };
    const json = JSON.stringify(payload);
    try {
      localStorage.setItem(SUPPORT_CHAT_SESSION_KEY, json);
    } catch {
      // QuotaExceeded — drop oldest half and retry once
      const trimmed: SupportChatSession = {
        ...payload,
        messages: payload.messages.slice(
          Math.floor(payload.messages.length / 2),
        ),
      };
      try {
        localStorage.setItem(SUPPORT_CHAT_SESSION_KEY, JSON.stringify(trimmed));
      } catch {
        // ignore private mode / hard quota
      }
    }
  } catch {
    // ignore
  }
}

export function readSupportChatSession(
  now = Date.now(),
): SupportChatSession | null {
  try {
    const raw = localStorage.getItem(SUPPORT_CHAT_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SupportChatSession>;
    if (
      !parsed ||
      parsed.v !== SUPPORT_CHAT_SESSION_VERSION ||
      !Array.isArray(parsed.messages) ||
      typeof parsed.updatedAt !== "number"
    ) {
      clearSupportChatSession();
      return null;
    }
    if (now - parsed.updatedAt > SUPPORT_CHAT_SESSION_TTL_MS) {
      clearSupportChatSession();
      return null;
    }
    const messages = parsed.messages.filter(isValidMessage);
    return {
      v: SUPPORT_CHAT_SESSION_VERSION,
      messages: trimMessagesForStorage(messages),
      open: Boolean(parsed.open),
      suggestEscalate: Boolean(parsed.suggestEscalate),
      updatedAt: parsed.updatedAt,
    };
  } catch {
    clearSupportChatSession();
    return null;
  }
}

export function clearSupportChatSession(): void {
  try {
    localStorage.removeItem(SUPPORT_CHAT_SESSION_KEY);
  } catch {
    // ignore
  }
}

let idCounter = 0;
function nextId(): string {
  idCounter += 1;
  return `sc-${Date.now()}-${idCounter}`;
}

function readInitialSession(): SupportChatSession | null {
  if (typeof window === "undefined") return null;
  return readSupportChatSession();
}

export function useSupportChat(options?: { enabled?: boolean }) {
  const enabledOpt = options?.enabled !== false;
  const initialSessionRef = useRef<SupportChatSession | null | undefined>(
    undefined,
  );
  if (initialSessionRef.current === undefined) {
    initialSessionRef.current = readInitialSession();
  }
  const initial = initialSessionRef.current;

  const [statusLoading, setStatusLoading] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(() => Boolean(initial?.open));
  const [messages, setMessages] = useState<SupportChatMessage[]>(
    () => initial?.messages ?? [],
  );
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestEscalate, setSuggestEscalate] = useState(() =>
    Boolean(initial?.suggestEscalate),
  );
  const [escalating, setEscalating] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Initial + soft re-check when the tab becomes visible again (admin may have
  // toggled the product off while this SPA stayed open).
  useEffect(() => {
    if (!enabledOpt) {
      setEnabled(false);
      setStatusLoading(false);
      return;
    }

    let cancelled = false;
    let isFirst = true;

    const refreshStatus = async () => {
      try {
        const res = await fetch(buildApiUrl("/support/chat/status"), {
          credentials: "include",
        });
        if (!res.ok) throw new Error("status failed");
        const data = (await res.json()) as { enabled?: boolean };
        if (cancelled) return;
        const next = Boolean(data.enabled);
        setEnabled(next);
        if (!next) {
          setOpen(false);
        }
      } catch {
        if (!cancelled) {
          setEnabled(false);
          setOpen(false);
        }
      } finally {
        if (!cancelled && isFirst) {
          setStatusLoading(false);
          isFirst = false;
        }
      }
    };

    void refreshStatus();

    const onVisible = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void refreshStatus();
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisible);
    }

    return () => {
      cancelled = true;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisible);
      }
    };
  }, [enabledOpt]);

  // Persist transcript + panel state to the device (debounced while streaming).
  useEffect(() => {
    const flush = () => {
      if (messages.length === 0 && !open) {
        clearSupportChatSession();
        return;
      }
      writeSupportChatSession({
        v: SUPPORT_CHAT_SESSION_VERSION,
        messages,
        open,
        suggestEscalate,
        updatedAt: Date.now(),
      });
    };

    if (persistTimerRef.current) {
      clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }

    if (streaming) {
      persistTimerRef.current = setTimeout(flush, SESSION_PERSIST_DEBOUNCE_MS);
    } else {
      flush();
    }

    // Hard reload / tab close mid-stream: flush latest tokens before unload.
    const onPageHide = () => flush();
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", onPageHide);
    }

    return () => {
      if (persistTimerRef.current) {
        clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("pagehide", onPageHide);
      }
    };
  }, [messages, open, suggestEscalate, streaming]);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setMessages([]);
    setError(null);
    setSuggestEscalate(false);
    setStreaming(false);
    clearSupportChatSession();
  }, []);

  const sendMessage = useCallback(async (
    text: string,
    historyOverride?: SupportChatMessage[],
  ) => {
    const content = text.trim();
    if (!content || streaming) return;

    setError(null);
    setSuggestEscalate(false);

    const userMsg: SupportChatMessage = {
      id: nextId(),
      role: "user",
      content,
    };
    const assistantId = nextId();
    const assistantMsg: SupportChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      sources: [],
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setStreaming(true);

    const history = [...(historyOverride ?? messages), userMsg].map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const ac = new AbortController();
    abortRef.current = ac;

    try {
      // Ensure the anonymous session cookie from GET /chat/status exists before
      // POST — required server-side so scrapers cannot burn Z.AI without a prior GET.
      await fetch(buildApiUrl("/support/chat/status"), {
        credentials: "include",
        signal: ac.signal,
      });

      const res = await fetch(buildApiUrl("/support/chat"), {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ messages: history }),
        signal: ac.signal,
      });

      if (!res.ok) {
        let message = "Failed to reach the support assistant.";
        try {
          const body = (await res.json()) as { message?: string; error?: string };
          message = body.message || body.error || message;
        } catch {
          // ignore
        }
        throw new Error(message);
      }

      if (!res.body) throw new Error("Empty response from support assistant.");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let receivedDone = false;

      const handleEvent = (event: SseEvent) => {
        if (event.type === "sources") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, sources: event.sources } : m,
            ),
          );
        } else if (event.type === "pricing") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, pricing: event.cards } : m,
            ),
          );
        } else if (event.type === "token") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: m.content + event.delta }
                : m,
            ),
          );
        } else if (event.type === "done") {
          receivedDone = true;
          if (event.suggestEscalate) setSuggestEscalate(true);
        } else if (event.type === "error") {
          setError(event.message);
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        buffer = parseSseChunk(buffer, handleEvent);
      }
      if (buffer.trim()) parseSseChunk(`${buffer}\n`, handleEvent);

      if (!receivedDone) {
        // stream ended without done — still OK if we got content
      }
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        // cancelled
      } else {
        const message =
          err instanceof Error
            ? err.message
            : "Failed to reach the support assistant.";
        setError(message);
        setMessages((prev) =>
          prev.filter(
            (m) =>
              !(m.id === assistantId && m.role === "assistant" && !m.content),
          ),
        );
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  }, [messages, streaming]);

  const cancelStream = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const retryLastMessage = useCallback(async () => {
    if (streaming) return;
    const lastUser = [...messages].reverse().find((message) => message.role === "user");
    if (!lastUser) return;
    const lastUserIndex = messages.findIndex((message) => message.id === lastUser.id);
    const history = lastUserIndex >= 0 ? messages.slice(0, lastUserIndex) : messages;
    setMessages(history);
    await sendMessage(lastUser.content, history);
  }, [messages, sendMessage, streaming]);

  const escalateToTicket = useCallback(async (): Promise<string | null> => {
    setEscalating(true);
    setError(null);
    try {
      const handoff = readSupportChatHandoff();
      const payloadMessages =
        messages.length > 0
          ? messages.map((m) => ({
              role: m.role,
              content: m.content,
            }))
          : handoff?.messages || [];

      if (payloadMessages.length === 0) {
        throw new Error("No chat transcript to escalate.");
      }

      const res = await fetch(buildApiUrl("/support/chat/escalate"), {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ messages: payloadMessages }),
      });
      if (!res.ok) {
        let message = "Failed to create support ticket.";
        try {
          const body = (await res.json()) as { message?: string; error?: string };
          message = body.message || body.error || message;
        } catch {
          // ignore
        }
        throw new Error(message);
      }
      const data = (await res.json()) as { ticket?: { id?: string } };
      const ticketId = data.ticket?.id;
      if (!ticketId) throw new Error("Ticket created but no id returned.");
      clearSupportChatHandoff();
      clearSupportChatSession();
      setMessages([]);
      setSuggestEscalate(false);
      return ticketId;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create support ticket.",
      );
      return null;
    } finally {
      setEscalating(false);
    }
  }, [messages]);

  const hasHandoffTranscript = useCallback((): boolean => {
    const handoff = readSupportChatHandoff();
    return Boolean(handoff?.messages && handoff.messages.length > 0);
  }, []);

  const prepareGuestHandoff = useCallback(() => {
    writeSupportChatHandoff(messages);
  }, [messages]);

  return {
    statusLoading,
    enabled,
    open,
    setOpen,
    messages,
    streaming,
    cancelStream,
    retryLastMessage,
    error,
    suggestEscalate,
    setSuggestEscalate,
    escalating,
    sendMessage,
    reset,
    escalateToTicket,
    prepareGuestHandoff,
    hasHandoffTranscript,
  };
}
