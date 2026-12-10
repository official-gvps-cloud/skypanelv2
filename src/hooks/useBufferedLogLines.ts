import { useCallback, useEffect, useRef, useState } from "react";

const DEFAULT_MAX_BYTES = 256 * 1024;
const FLUSH_MS = 250;

/**
 * Buffers live log chunks and flushes them to state on an interval, so a burst
 * of SSE frames (the journalctl tail replay after each connect) costs one
 * render per flush instead of one render per chunk. The cap is on total
 * buffered bytes — a chunk-count cap does not bound memory because chunks are
 * arbitrary pipe buffers, not lines.
 */
export function useBufferedLogLines(maxBytes = DEFAULT_MAX_BYTES) {
  const [lines, setLines] = useState<string[]>([]);
  const pendingRef = useRef<string[]>([]);

  useEffect(() => {
    const flush = setInterval(() => {
      if (pendingRef.current.length === 0) return;
      const incoming = pendingRef.current;
      pendingRef.current = [];
      setLines((prev) => {
        const next = [...prev, ...incoming];
        let bytes = 0;
        for (const chunk of next) bytes += chunk.length;
        // Always retain the newest chunk even if a single chunk alone exceeds
        // the cap, so the pane never goes blank mid-stream.
        while (next.length > 1 && bytes > maxBytes) {
          bytes -= next[0].length;
          next.shift();
        }
        return next;
      });
    }, FLUSH_MS);
    return () => clearInterval(flush);
  }, [maxBytes]);

  const push = useCallback((chunk: string) => {
    pendingRef.current.push(chunk);
  }, []);

  const reset = useCallback(() => {
    pendingRef.current = [];
    setLines([]);
  }, []);

  return { lines, push, reset };
}
