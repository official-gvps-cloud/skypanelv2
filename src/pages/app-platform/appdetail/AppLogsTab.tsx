import { useEffect, useMemo, useRef, useState } from "react";
import { buildApiUrl } from "@/lib/api";
import { openPlatformLogStream } from "@/lib/platformLogStream";
import { useBufferedLogLines } from "@/hooks/useBufferedLogLines";
import { Button } from "@/components/ui/button";

const TAIL_SIZES = [100, 200, 500, 1000];
const LOG_STREAM_CONNECT_DEBOUNCE_MS = 250;

export default function AppLogsTab({ app }: { app: any }) {
  const { lines, push, reset } = useBufferedLogLines();
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState("Connecting…");
  const [tail, setTail] = useState(200);
  const [connectTail, setConnectTail] = useState(200);
  const [follow, setFollow] = useState(true);
  const preRef = useRef<HTMLPreElement>(null);
  const streamGenRef = useRef(0);

  useEffect(() => {
    if (tail === connectTail) return;
    setConnected(false);
    setStatus("Switching…");
    const timer = setTimeout(() => setConnectTail(tail), LOG_STREAM_CONNECT_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [tail, connectTail]);

  useEffect(() => {
    const gen = ++streamGenRef.current;
    const isActive = () => streamGenRef.current === gen;

    reset();
    setConnected(false);
    setStatus("Connecting…");
    const url = buildApiUrl(`/platform/apps/${app.id}/logs/stream?tail=${connectTail}`);
    return openPlatformLogStream(url, {
      onOpen: () => {
        if (!isActive()) return;
        setConnected(true);
        setStatus("Live");
      },
      onMessage: (evt) => {
        if (!isActive()) return;
        try {
          const parsed = JSON.parse(evt.data);
          if (parsed.data) push(String(parsed.data));
        } catch { /* ignore malformed frame */ }
      },
      onLogError: (evt) => {
        if (!isActive()) return;
        try {
          const parsed = JSON.parse(String(evt.data || "{}"));
          setStatus(parsed.message ? String(parsed.message) : "Log stream failed");
        } catch {
          setStatus("Log stream failed");
        }
        setConnected(false);
      },
      onEnd: () => {
        if (!isActive()) return;
        setConnected(false);
        setStatus((prev) => (prev === "Live" ? "Disconnected" : prev));
      },
      onOffline: () => {
        if (!isActive()) return;
        setStatus("Agent is offline");
        setConnected(false);
      },
      onReset: () => {
        if (!isActive()) return;
        reset();
      },
    });
  }, [app.id, connectTail, push, reset]);

  useEffect(() => {
    if (follow && preRef.current) preRef.current.scrollTop = preRef.current.scrollHeight;
  }, [lines, follow]);

  const text = useMemo(() => lines.join(""), [lines]);

  const download = () => {
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${app.slug}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <span className={`size-2 rounded-full ${connected ? "bg-emerald-500" : "bg-muted-foreground/40"}`} />
          {connected ? "Live" : status}
          <select className="rounded-md border bg-background px-2 py-1" value={tail} onChange={(e) => setTail(Number(e.target.value))}>
            {TAIL_SIZES.map((n) => <option key={n} value={n}>tail {n}</option>)}
          </select>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant={follow ? "default" : "outline"} onClick={() => setFollow((f) => !f)}>
            {follow ? "Following" : "Follow"}
          </Button>
          <Button size="sm" variant="outline" onClick={download}>Download</Button>
        </div>
      </div>
      <pre
        ref={preRef}
        className="rounded-lg border border-border border-l-2 border-l-primary/40 overflow-auto bg-card p-4 text-xs font-mono whitespace-pre-wrap h-[520px]"
      >
        {lines.length > 0 ? text : "Waiting for logs…"}
      </pre>
    </div>
  );
}
