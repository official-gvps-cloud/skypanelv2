import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BRAND_NAME } from "@/lib/brand";
import type { ChatSessionMeta } from "@/components/hosting/OpenclawChatSidebar";

export interface MessageUsage {
  input?: number;
  output?: number;
  total?: number;
  contextUsed?: number;
  contextLimit?: number;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  usage?: MessageUsage;
}

export interface AgentOption {
  id: string;
  label: string;
}

export interface ModelOption {
  /** Model ref in `provider/model` form, e.g. "openai/gpt-5.4". Sent to the gateway. */
  id: string;
  /** Human-readable label for the dropdown. */
  label: string;
  /** Optional provider name for the icon/badge. */
  provider?: string;
}

export type ConnState =
  | "connecting"
  | "pairing"
  | "ready"
  | "streaming"
  | "error"
  | "closed";

/**
 * Session keys for chats created from this surface are prefixed with a
 * brand-derived slug (e.g. `gvpscloud-`), matching the rest of the app. The
 * gateway accepts arbitrary keys on chat.send, so this is a traceability
 * convention only — the sidebar shows ALL gateway sessions regardless of
 * prefix (see parseSessionRows).
 */
const SESSION_PREFIX = `${BRAND_NAME.toLowerCase().replace(/[^a-z0-9]+/g, "")}-`;

function buildChatWsUrl(subscriptionId: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost";
  const url = new URL(`/api/hosting/${encodeURIComponent(subscriptionId)}/openclaw/chat`, origin);
  const isHttps =
    url.protocol === "https:" ||
    (typeof window !== "undefined" && window.location.protocol === "https:");
  url.protocol = isHttps ? "wss:" : "ws:";
  return url.toString();
}

function makeSessionKey(): string {
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${SESSION_PREFIX}${id}`;
}

function makeRpcId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function deriveTitle(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  if (!trimmed) return "New chat";
  return trimmed.length > 40 ? `${trimmed.slice(0, 40)}…` : trimmed;
}

/** Extract plain text from a gateway transcript message (string or block array). */
function extractMessageText(msg: any): string {
  const content = msg?.content ?? msg?.text ?? msg?.message;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (typeof block === "string") return block;
        if (typeof block?.text === "string") return block.text;
        return "";
      })
      .join("");
  }
  return "";
}

function parseHistoryMessages(payload: any): ChatMessage[] {
  const rows = Array.isArray(payload) ? payload : payload?.messages ?? [];
  const out: ChatMessage[] = [];
  if (!Array.isArray(rows)) return out;
  for (const row of rows) {
    const role = typeof row?.role === "string" ? row.role : "";
    if (role !== "user" && role !== "assistant") continue;
    const text = extractMessageText(row);
    if (!text.trim()) continue;
    out.push({ role, content: text });
  }
  return out;
}

function parseSessionRows(payload: any): ChatSessionMeta[] {
  const rows = Array.isArray(payload) ? payload : payload?.sessions ?? payload?.items ?? [];
  const out: ChatSessionMeta[] = [];
  if (!Array.isArray(rows)) return out;
  for (const row of rows) {
    const key =
      typeof row?.key === "string"
        ? row.key
        : typeof row?.sessionKey === "string"
          ? row.sessionKey
          : "";
    if (!key) continue;
    const title =
      (typeof row?.label === "string" && row.label) ||
      (typeof row?.derivedTitle === "string" && row.derivedTitle) ||
      (typeof row?.title === "string" && row.title) ||
      "New chat";
    const updatedAtRaw = row?.updatedAt ?? row?.updatedAtMs ?? row?.lastMessageAt ?? row?.createdAt;
    const updatedAt = typeof updatedAtRaw === "number" ? updatedAtRaw : undefined;
    const agentId = typeof row?.agentId === "string" ? row.agentId : undefined;
    out.push({ key, title, updatedAt, agentId });
  }
  out.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  return out;
}

/**
 * Normalize the `models.list` response into dropdown options. The exact entry
 * shape isn't documented, so try common field names: id/ref/value for the ref,
 * label/name/displayName for the label, provider/family for the provider.
 */
function parseModelRows(payload: any): ModelOption[] {
  const rows = Array.isArray(payload) ? payload : payload?.models ?? payload?.items ?? [];
  const out: ModelOption[] = [];
  if (!Array.isArray(rows)) return out;
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const id =
      (typeof row.ref === "string" && row.ref) ||
      (typeof row.id === "string" && row.id) ||
      (typeof row.value === "string" && row.value) ||
      "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label =
      (typeof row.label === "string" && row.label) ||
      (typeof row.displayName === "string" && row.displayName) ||
      (typeof row.name === "string" && row.name) ||
      id;
    const provider =
      (typeof row.provider === "string" && row.provider) ||
      (typeof row.family === "string" && row.family) ||
      id.split("/")[0] ||
      undefined;
    out.push({ id, label, provider });
  }
  return out;
}

interface PendingRpc {
  resolve: (payload: any) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * OpenClaw chat state + WS bridge client. The bridge speaks the OpenClaw
 * Gateway protocol server-side; the access token never reaches the browser.
 *
 * Sessions, transcripts, and agents all live on the customer's gateway:
 * sessions.list / chat.history / sessions.patch / sessions.reset /
 * sessions.delete / agents.list are proxied over the same socket as
 * whitelisted RPCs.
 */
export function useOpenclawChat(subscriptionId: string) {
  const [connState, setConnState] = useState<ConnState>("connecting");
  const [gatewayMessage, setGatewayMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState("");

  const [sessions, setSessions] = useState<ChatSessionMeta[]>([]);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [messagesBySession, setMessagesBySession] = useState<Record<string, ChatMessage[]>>({});
  const [historyLoading, setHistoryLoading] = useState(false);
  // Usage arrives on a separate `model.usage` event, possibly before/after the
  // terminal `done`; stash it by runId until the assistant message lands.
  const usageByRunIdRef = useRef<Record<string, MessageUsage>>({});

  const [agents, setAgents] = useState<AgentOption[]>([{ id: "main", label: "Default agent" }]);
  const [agentBySession, setAgentBySession] = useState<Record<string, string>>({});
  const [defaultAgentId, setDefaultAgentId] = useState("main");

  const [models, setModels] = useState<ModelOption[]>([]);
  const [modelBySession, setModelBySession] = useState<Record<string, string>>({});
  const [modelsAvailable, setModelsAvailable] = useState<boolean | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const connectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rpcPendingRef = useRef<Map<string, PendingRpc>>(new Map());
  const streamingRef = useRef(false);
  const assistantBufferRef = useRef("");
  const activeKeyRef = useRef<string | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  const hydratedRef = useRef<Set<string>>(new Set());
  // First-message titles wait until the gateway creates the session (on
  // chat.send ack) before sessions.patch can label it.
  const pendingLabelRef = useRef<{ key: string; title: string } | null>(null);

  useEffect(() => {
    activeKeyRef.current = activeKey;
  }, [activeKey]);

  const messages = useMemo(
    () => (activeKey ? messagesBySession[activeKey] ?? [] : []),
    [messagesBySession, activeKey],
  );
  const agentId = (activeKey && agentBySession[activeKey]) || defaultAgentId;
  const activeModelId = activeKey ? modelBySession[activeKey] : undefined;

  const rpc = useCallback(
    (method: string, params: Record<string, unknown> = {}, timeoutMs = 30_000): Promise<any> => {
      return new Promise((resolve, reject) => {
        const ws = wsRef.current;
        if (!ws || ws.readyState !== WebSocket.OPEN) {
          reject(new Error("Not connected"));
          return;
        }
        const id = makeRpcId();
        const timer = setTimeout(() => {
          rpcPendingRef.current.delete(id);
          reject(new Error(`Request timed out: ${method}`));
        }, timeoutMs);
        rpcPendingRef.current.set(id, { resolve, reject, timer });
        ws.send(JSON.stringify({ type: "rpc", id, method, params }));
      });
    },
    [],
  );

  const updateSessionMessages = useCallback(
    (key: string, updater: (msgs: ChatMessage[]) => ChatMessage[]) => {
      setMessagesBySession((prev) => ({ ...prev, [key]: updater(prev[key] ?? []) }));
    },
    [],
  );

  const loadAgents = useCallback(async () => {
    try {
      const payload = await rpc("agents.list");
      const rows = Array.isArray(payload?.agents) ? payload.agents : [];
      const list: AgentOption[] = [];
      const seen = new Set<string>();
      for (const row of rows) {
        const id = typeof row?.id === "string" ? row.id : null;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const label =
          (typeof row?.identity?.name === "string" && row.identity.name) ||
          (typeof row?.name === "string" && row.name) ||
          id;
        list.push({ id, label });
      }
      if (list.length > 0) {
        setAgents(list);
        const def = typeof payload?.defaultId === "string" ? payload.defaultId : list[0].id;
        setDefaultAgentId(list.some((a) => a.id === def) ? def : list[0].id);
      }
    } catch {
      /* keep defaults */
    }
  }, [rpc]);

  const loadModels = useCallback(async () => {
    try {
      const payload = await rpc("models.list", { view: "default" });
      const list = parseModelRows(payload);
      setModels(list);
      setModelsAvailable(list.length > 0);
    } catch {
      // models.list unsupported or denied — hide the selector, keep chat working.
      setModelsAvailable(false);
    }
  }, [rpc]);

  const loadSessions = useCallback(async (): Promise<ChatSessionMeta[]> => {
    try {
      const payload = await rpc("sessions.list", {
        limit: 100,
        includeDerivedTitles: true,
      });
      const rows = parseSessionRows(payload);
      setSessions((prev) => {
        // Keep local not-yet-persisted sessions (no messages sent) at the top.
        const known = new Set(rows.map((r) => r.key));
        const localOnly = prev.filter(
          (s) => !known.has(s.key) && (hydratedRef.current.has(s.key) || s.key === activeKeyRef.current),
        );
        return [...localOnly, ...rows];
      });
      return rows;
    } catch {
      return [];
    }
  }, [rpc]);

  const loadHistory = useCallback(
    async (key: string) => {
      if (hydratedRef.current.has(key)) return;
      setHistoryLoading(true);
      try {
        const payload = await rpc("chat.history", { sessionKey: key, limit: 200 });
        const history = parseHistoryMessages(payload);
        hydratedRef.current.add(key);
        setMessagesBySession((prev) => {
          const local = prev[key] ?? [];
          // Prefer whichever transcript is longer — mid-stream local state wins.
          return { ...prev, [key]: history.length >= local.length ? history : local };
        });
      } catch {
        // Leave un-hydrated so a later (re)connect retries the fetch.
      } finally {
        setHistoryLoading(false);
      }
    },
    [rpc],
  );

  const onGatewayConnected = useCallback(async () => {
    void loadAgents();
    void loadModels();
    const rows = await loadSessions();
    setActiveKey((current) => {
      if (current) return current;
      if (rows.length > 0) return rows[0].key;
      const fresh = makeSessionKey();
      setSessions((prev) => [{ key: fresh, title: "New chat" }, ...prev]);
      hydratedRef.current.add(fresh);
      return fresh;
    });
  }, [loadAgents, loadModels, loadSessions]);

  // Hydrate transcript when the selected session changes.
  useEffect(() => {
    if (activeKey && (connState === "ready" || connState === "streaming")) {
      void loadHistory(activeKey);
    }
  }, [activeKey, connState, loadHistory]);

  const connect = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState !== WebSocket.CLOSED) return;
    setConnState("connecting");
    setGatewayMessage(null);
    setError(null);

    const ws = new WebSocket(buildChatWsUrl(subscriptionId));
    wsRef.current = ws;

    ws.onmessage = (event) => {
      let msg: any;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      switch (msg.type) {
        case "ready":
          // Auth + install checks passed; gateway status events follow.
          break;
        case "gateway": {
          const status = msg.status;
          if (status === "connecting") setConnState((prev) => (prev === "streaming" ? prev : "connecting"));
          else if (status === "pairing") setConnState("pairing");
          else if (status === "connected") {
            setConnState((prev) => (prev === "streaming" ? prev : "ready"));
            setGatewayMessage(null);
            setError(null);
            void onGatewayConnected();
          } else if (status === "error") {
            setGatewayMessage(typeof msg.message === "string" ? msg.message : "Gateway connection failed");
            setConnState("error");
          }
          break;
        }
        case "start": {
          streamingRef.current = true;
          assistantBufferRef.current = "";
          activeRunIdRef.current = typeof msg.runId === "string" ? msg.runId : null;
          setConnState("streaming");
          const key = activeKeyRef.current;
          const runId = activeRunIdRef.current;
          const earlyUsage = runId ? usageByRunIdRef.current[runId] : undefined;
          if (key) updateSessionMessages(key, (msgs) => [...msgs, { role: "assistant", content: "", usage: earlyUsage }]);
          const pendingLabel = pendingLabelRef.current;
          if (pendingLabel && pendingLabel.key === key) {
            pendingLabelRef.current = null;
            rpc("sessions.patch", { key: pendingLabel.key, label: pendingLabel.title }).catch(() => {
              /* best-effort */
            });
          }
          break;
        }
        case "usage": {
          const runId = typeof msg.runId === "string" ? msg.runId : activeRunIdRef.current;
          if (!runId) break;
          const usage: MessageUsage = {
            input: typeof msg.input === "number" ? msg.input : undefined,
            output: typeof msg.output === "number" ? msg.output : undefined,
            total: typeof msg.total === "number" ? msg.total : undefined,
            contextUsed: typeof msg.contextUsed === "number" ? msg.contextUsed : undefined,
            contextLimit: typeof msg.contextLimit === "number" ? msg.contextLimit : undefined,
          };
          usageByRunIdRef.current[runId] = usage;
          const key = activeKeyRef.current;
          if (key) {
            updateSessionMessages(key, (msgs) => {
              const next = [...msgs];
              const last = next[next.length - 1];
              if (last && last.role === "assistant") {
                next[next.length - 1] = { ...last, usage };
              }
              return next;
            });
          }
          break;
        }
        case "token": {
          if (!streamingRef.current) return;
          const delta = typeof msg.delta === "string" ? msg.delta : "";
          if (msg.replace === true) assistantBufferRef.current = delta;
          else assistantBufferRef.current += delta;
          const snapshot = assistantBufferRef.current;
          const key = activeKeyRef.current;
          if (key) {
            updateSessionMessages(key, (msgs) => {
              const next = [...msgs];
              const last = next[next.length - 1];
              if (last && last.role === "assistant") {
                next[next.length - 1] = { ...last, content: snapshot };
              }
              return next;
            });
          }
          break;
        }
        case "done": {
          streamingRef.current = false;
          activeRunIdRef.current = null;
          const key = activeKeyRef.current;
          if (key) {
            updateSessionMessages(key, (msgs) => {
              const last = msgs[msgs.length - 1];
              if (last && last.role === "assistant" && last.content === "") {
                return msgs.slice(0, -1);
              }
              return msgs;
            });
          }
          setConnState(ws.readyState === WebSocket.OPEN ? "ready" : "closed");
          break;
        }
        case "error": {
          const wasStreaming = streamingRef.current;
          streamingRef.current = false;
          activeRunIdRef.current = null;
          const message = typeof msg.message === "string" ? msg.message : "Unknown gateway error";
          setError(message);
          const key = activeKeyRef.current;
          if (key && wasStreaming) {
            updateSessionMessages(key, (msgs) => {
              const last = msgs[msgs.length - 1];
              if (last && last.role === "assistant" && last.content === "") {
                return msgs.slice(0, -1);
              }
              return msgs;
            });
          }
          setConnState(ws.readyState === WebSocket.OPEN ? "ready" : "error");
          break;
        }
        case "rpc": {
          const id = typeof msg.id === "string" ? msg.id : "";
          const pending = rpcPendingRef.current.get(id);
          if (!pending) return;
          rpcPendingRef.current.delete(id);
          clearTimeout(pending.timer);
          if (msg.ok) pending.resolve(msg.payload);
          else pending.reject(new Error(typeof msg.error === "string" ? msg.error : "Request failed"));
          break;
        }
        case "pong":
          break;
        default:
          break;
      }
    };
    ws.onerror = () => {
      // Only surface an error if this is still the active socket. React
      // StrictMode (dev) mounts→tears down→remounts: the torn-down socket's
      // error/close is expected teardown, not a real connection failure.
      if (wsRef.current !== ws) return;
      setError("WebSocket connection error");
      setConnState("error");
    };
    ws.onclose = () => {
      streamingRef.current = false;
      if (wsRef.current === ws) {
        wsRef.current = null;
        setConnState((prev) => (prev === "error" ? "error" : "closed"));
      }
      if (wsRef.current) return;
      for (const [, pending] of rpcPendingRef.current) {
        clearTimeout(pending.timer);
        pending.reject(new Error("Connection closed"));
      }
      rpcPendingRef.current.clear();
    };
  }, [subscriptionId, onGatewayConnected, updateSessionMessages, rpc]);

  // Connect on mount; clean up on unmount. Deferred so StrictMode cancel works.
  useEffect(() => {
    connectTimerRef.current = setTimeout(() => {
      connectTimerRef.current = null;
      connect();
    }, 0);
    return () => {
      if (connectTimerRef.current) {
        clearTimeout(connectTimerRef.current);
        connectTimerRef.current = null;
      }
      try {
        wsRef.current?.close();
      } catch {
        /* ignore */
      }
      wsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscriptionId]);

  // Heartbeat to keep the WS alive through idle proxies.
  useEffect(() => {
    const id = setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ type: "ping" }));
        } catch {
          /* ignore */
        }
      }
    }, 30_000);
    return () => clearInterval(id);
  }, []);

  const reconnect = useCallback(() => {
    try {
      wsRef.current?.close();
    } catch {
      /* ignore */
    }
    wsRef.current = null;
    setError(null);
    setGatewayMessage(null);
    connect();
  }, [connect]);

  const newChat = useCallback(() => {
    const fresh = makeSessionKey();
    hydratedRef.current.add(fresh);
    setSessions((prev) => [{ key: fresh, title: "New chat" }, ...prev]);
    setActiveKey(fresh);
    setError(null);
  }, []);

  const rename = useCallback(
    async (key: string, title: string) => {
      let prevTitle = title;
      setSessions((prev) => {
        const found = prev.find((s) => s.key === key);
        if (found) prevTitle = found.title;
        return prev.map((s) => (s.key === key ? { ...s, title } : s));
      });
      setError(null);
      try {
        await rpc("sessions.patch", { key, label: title });
      } catch (err) {
        setSessions((prev) => prev.map((s) => (s.key === key ? { ...s, title: prevTitle } : s)));
        setError(err instanceof Error ? err.message : "Failed to rename chat");
      }
    },
    [rpc],
  );

  const reset = useCallback(
    async (key: string) => {
      const prevMessages = messagesBySession[key] ?? [];
      setMessagesBySession((prev) => ({ ...prev, [key]: [] }));
      setSessions((prev) => prev.map((s) => (s.key === key ? { ...s, title: "New chat" } : s)));
      setError(null);
      try {
        await rpc("sessions.reset", { key, reason: "reset" });
      } catch (err) {
        setMessagesBySession((prev) => ({ ...prev, [key]: prevMessages }));
        setError(err instanceof Error ? err.message : "Failed to clear conversation");
      }
    },
    [rpc, messagesBySession],
  );

  const deleteSession = useCallback(
    async (key: string) => {
      const wasActive = activeKeyRef.current === key;
      const prevMessages = messagesBySession[key] ?? [];
      const prevSessions = sessions;
      hydratedRef.current.delete(key);
      setMessagesBySession((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setSessions((prev) => {
        const filtered = prev.filter((s) => s.key !== key);
        if (wasActive) {
          if (filtered.length > 0) {
            setActiveKey(filtered[0].key);
          } else {
            const fresh = makeSessionKey();
            hydratedRef.current.add(fresh);
            setActiveKey(fresh);
            return [{ key: fresh, title: "New chat" }];
          }
        }
        return filtered;
      });
      setError(null);
      try {
        await rpc("sessions.delete", { key });
      } catch (err) {
        setSessions(prevSessions);
        setMessagesBySession((prev) => ({ ...prev, [key]: prevMessages }));
        void loadSessions();
        setError(err instanceof Error ? err.message : "Failed to delete chat");
      }
    },
    [rpc, sessions, messagesBySession, loadSessions],
  );

  const setAgentId = useCallback(
    (id: string) => {
      if (!activeKey) return;
      setAgentBySession((prev) => ({ ...prev, [activeKey]: id }));
    },
    [activeKey],
  );

  const setModelId = useCallback(
    (modelId: string | null) => {
      if (!activeKey) return;
      if (modelId === null || modelId === "") {
        setModelBySession((prev) => {
          const next = { ...prev };
          delete next[activeKey];
          return next;
        });
        rpc("sessions.patch", { key: activeKey, model: "" }).catch(() => {
          /* best-effort */
        });
        return;
      }
      setModelBySession((prev) => ({ ...prev, [activeKey]: modelId }));
      rpc("sessions.patch", { key: activeKey, model: modelId }).catch(() => {
        /* best-effort; the local selection still applies for the next send */
      });
    },
    [activeKey, rpc],
  );

  const send = useCallback(() => {
    const text = input.trim();
    const key = activeKeyRef.current;
    const ws = wsRef.current;
    if (!text || streamingRef.current || !key) return;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setError("Not connected — hit Reconnect and try again.");
      return;
    }

    const isFirst = (messagesBySession[key] ?? []).length === 0;
    updateSessionMessages(key, (msgs) => [...msgs, { role: "user", content: text }]);
    if (isFirst) {
      const title = deriveTitle(text);
      setSessions((prev) => prev.map((s) => (s.key === key ? { ...s, title, updatedAt: Date.now() } : s)));
      pendingLabelRef.current = { key, title };
    } else {
      setSessions((prev) => prev.map((s) => (s.key === key ? { ...s, updatedAt: Date.now() } : s)));
    }
    setInput("");
    setError(null);

    ws.send(JSON.stringify({ type: "input", text, sessionKey: key, agentId }));
  }, [input, agentId, messagesBySession, updateSessionMessages]);

  const stop = useCallback(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "abort" }));
    }
  }, []);

  return {
    connState,
    error,
    gatewayMessage,
    reconnect,
    sessions,
    activeKey,
    setActiveKey,
    newChat,
    rename,
    reset,
    deleteSession,
    messages,
    historyLoading,
    agents,
    agentId,
    setAgentId,
    models,
    modelsAvailable: modelsAvailable === true,
    activeModelId,
    setModelId,
    input,
    setInput,
    send,
    stop,
  };
}
