/**
 * Shared SSE wrapper for platform log streams (host logs, app compose logs,
 * deploy logs).
 *
 * Hardened connection lifecycle:
 * - Connect watchdog: a request that never opens (wedged proxy slot, stuck
 *   pending request) is closed after CONNECT_TIMEOUT_MS instead of hanging
 *   the UI on "Connecting…" forever.
 * - Single reconnect authority: on any error the EventSource is closed
 *   immediately so the browser's native auto-retry cannot race our own
 *   backoff loop.
 * - Bounded backoff: consecutive failed connects back off exponentially and
 *   give up after MAX_RECONNECT_ATTEMPTS; a successful open resets the
 *   budget. `reopen()` on the returned handle restarts a given-up stream
 *   (Retry button).
 */

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 15_000;
const MAX_RECONNECT_ATTEMPTS = 5;
export const CONNECT_TIMEOUT_MS = 4000;

const TERMINAL_STATUSES = new Set(["succeeded", "failed", "cancelled"]);

export function isTerminalEnd(data: string): boolean {
  try {
    const parsed = JSON.parse(data || "{}");
    if (parsed?.replay === true) return true;
    // The agent ended this stream because a newer one superseded it — final
    // by definition, so reconnecting must not run (it would race the newer
    // stream and re-trigger the kill). Ends without this flag (connection
    // loss, agent restart) stay non-terminal to keep auto-reconnect.
    if (parsed?.superseded === true) return true;
    return TERMINAL_STATUSES.has(String(parsed?.status || ""));
  } catch {
    return false;
  }
}

export type PlatformLogStreamHandlers = {
  onOpen?: () => void;
  onMessage?: (event: MessageEvent) => void;
  onLogError?: (event: MessageEvent) => void;
  onEnd?: (event: MessageEvent) => void;
  onOffline?: () => void;
  /**
   * Fires when a reconnect opens (never on the first connection). The server
   * replays the tail on every new connection, so callers must clear any
   * buffered lines here or the replay is appended to stale content forever.
   */
  onReset?: () => void;
  /** Fires on the `meta` named event (host-log hub: which sources exist). */
  onMeta?: (sources: string[]) => void;
  /**
   * Fires once when the reconnect budget is exhausted — the stream is now
   * stopped and the UI should offer an explicit Retry via `reopen()`.
   */
  onGiveUp?: () => void;
};

export type PlatformLogStreamHandle = { (): void; reopen: () => void };

export function openPlatformLogStream(
  url: string,
  handlers: PlatformLogStreamHandlers,
): PlatformLogStreamHandle {
  let source: EventSource | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let connectTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let givenUp = false;
  let openedOnce = false;
  /** Consecutive failed connects since the last successful open. */
  let failedAttempts = 0;
  let logErrorListener: ((event: Event) => void) | null = null;
  let endListener: ((event: Event) => void) | null = null;
  let metaListener: ((event: Event) => void) | null = null;

  const clearTimers = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (connectTimer) {
      clearTimeout(connectTimer);
      connectTimer = null;
    }
  };

  const closeSource = () => {
    if (connectTimer) {
      clearTimeout(connectTimer);
      connectTimer = null;
    }
    if (!source) return;
    source.onopen = null;
    source.onmessage = null;
    source.onerror = null;
    if (logErrorListener) source.removeEventListener("logerror", logErrorListener);
    if (endListener) source.removeEventListener("end", endListener);
    if (metaListener) source.removeEventListener("meta", metaListener);
    source.close();
    source = null;
    logErrorListener = null;
    endListener = null;
    metaListener = null;
  };

  const giveUp = () => {
    stopped = true;
    givenUp = true;
    clearTimers();
    closeSource();
    handlers.onGiveUp?.();
  };

  const scheduleReconnect = () => {
    if (stopped || timer) return;
    failedAttempts += 1;
    if (failedAttempts > MAX_RECONNECT_ATTEMPTS) {
      giveUp();
      return;
    }
    handlers.onOffline?.();
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** (failedAttempts - 1), RECONNECT_MAX_MS);
    timer = setTimeout(() => {
      timer = null;
      connect();
    }, delay);
  };

  const connect = () => {
    if (stopped) return;
    closeSource();
    const next = new EventSource(url, { withCredentials: true });
    source = next;
    // Watchdog: a request that never completes must not wedge the tab.
    connectTimer = setTimeout(() => {
      connectTimer = null;
      closeSource();
      scheduleReconnect();
    }, CONNECT_TIMEOUT_MS);
    next.onopen = () => {
      if (stopped) return;
      if (connectTimer) {
        clearTimeout(connectTimer);
        connectTimer = null;
      }
      if (openedOnce) handlers.onReset?.();
      openedOnce = true;
      failedAttempts = 0;
      handlers.onOpen?.();
    };
    next.onmessage = (event) => {
      if (stopped) return;
      handlers.onMessage?.(event);
    };
    logErrorListener = (event) => {
      if (stopped) return;
      handlers.onLogError?.(event as MessageEvent);
    };
    endListener = (event) => {
      if (stopped) return;
      const terminal = isTerminalEnd(String((event as MessageEvent).data || ""));
      if (terminal) {
        stopped = true;
        clearTimers();
        closeSource();
      }
      handlers.onEnd?.(event as MessageEvent);
    };
    metaListener = (event) => {
      if (stopped) return;
      try {
        const parsed = JSON.parse(String((event as MessageEvent).data || "{}"));
        if (Array.isArray(parsed?.sources)) handlers.onMeta?.(parsed.sources.map(String));
      } catch {
        /* ignore malformed meta frame */
      }
    };
    next.addEventListener("logerror", logErrorListener);
    next.addEventListener("end", endListener);
    next.addEventListener("meta", metaListener);
    next.onerror = () => {
      if (stopped) return;
      // Close before the browser's native retry can fire — this wrapper is
      // the only reconnect authority.
      closeSource();
      scheduleReconnect();
    };
  };

  connect();
  const close = () => {
    stopped = true;
    clearTimers();
    closeSource();
  };
  const reopen = () => {
    // Only a stream stopped by giveUp() can be revived; a stream closed by
    // the caller stays closed.
    if (!givenUp) return;
    givenUp = false;
    stopped = false;
    failedAttempts = 0;
    openedOnce = false;
    connect();
  };
  const handle = close as PlatformLogStreamHandle;
  handle.reopen = reopen;
  return handle;
}
