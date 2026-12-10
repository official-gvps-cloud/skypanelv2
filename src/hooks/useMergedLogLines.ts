import { useCallback, useEffect, useRef, useState } from "react";

const DEFAULT_MAX_BYTES = 384 * 1024;
const FLUSH_MS = 250;

export type MergedLogEntry = { source: string; text: string };

/**
 * Buffers tagged log batches from the merged host-log stream in arrival
 * order (cross-source interleaving is preserved) and flushes them to state
 * on an interval, so the journalctl tail replay costs one render per flush
 * instead of one per chunk. The cap is on total buffered bytes. Source and
 * tail selection is a pure filter over `entries` in the component — it never
 * touches the stream.
 */
export function useMergedLogLines(maxBytes = DEFAULT_MAX_BYTES) {
  const [entries, setEntries] = useState<MergedLogEntry[]>([]);
  const pendingRef = useRef<MergedLogEntry[]>([]);

  useEffect(() => {
    const flush = setInterval(() => {
      if (pendingRef.current.length === 0) return;
      const incoming = pendingRef.current;
      pendingRef.current = [];
      setEntries((prev) => {
        const next = [...prev, ...incoming];
        let bytes = 0;
        for (const entry of next) bytes += entry.text.length;
        // Always retain the newest entry even if it alone exceeds the cap,
        // so the pane never goes blank mid-stream.
        while (next.length > 1 && bytes > maxBytes) {
          bytes -= next[0].text.length;
          next.shift();
        }
        return next;
      });
    }, FLUSH_MS);
    return () => clearInterval(flush);
  }, [maxBytes]);

  const push = useCallback((source: string, text: string) => {
    if (!text) return;
    pendingRef.current.push({ source, text });
  }, []);

  const reset = useCallback(() => {
    pendingRef.current = [];
    setEntries([]);
  }, []);

  return { entries, push, reset };
}
