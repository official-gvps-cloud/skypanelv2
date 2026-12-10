import { useEffect, useMemo, useRef, useState } from "react";
import { buildApiUrl } from "@/lib/api";
import { openPlatformLogStream, type PlatformLogStreamHandle } from "@/lib/platformLogStream";
import { useMergedLogLines } from "@/hooks/useMergedLogLines";
import { Button } from "@/components/ui/button";
import { toast } from "@/lib/toast";

const TAIL_SIZES = [25, 50, 100];
const SOURCES = [
  { id: "agent", label: "Agent" },
  { id: "caddy", label: "Caddy" },
  { id: "docker", label: "Docker" },
  { id: "firstboot", label: "First boot" },
] as const;

type HostLogSource = (typeof SOURCES)[number]["id"];

function friendlyStreamError(raw: string): string {
  if (/unknown action/i.test(raw)) {
    return "This agent cannot stream host logs yet. Reinstall the agent in Settings.";
  }
  if (/unknown host log source/i.test(raw)) {
    return "This agent cannot show merged logs yet. Reinstall the agent in Settings.";
  }
  return raw.replace(/\bLinode\b/gi, "server");
}

function saveTextFile(text: string, name: string) {
  const blob = new Blob([text], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Host logs for an App Platform server. ONE SSE connection per open page —
 * the stream always carries the merged sources, and switching source or tail
 * is a pure client-side filter over the buffered entries. Rapid tab clicking
 * therefore never opens, closes, or restarts a connection.
 */
export default function AppServerLogsTab({ serverId, agentVersion }: { serverId: string; agentVersion?: string | null }) {
  const [source, setSource] = useState<HostLogSource>("agent");
  const [tail, setTail] = useState(25);
  const { entries, push, reset } = useMergedLogLines();
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState("Connecting…");
  const [follow, setFollow] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  /** Sources this agent can stream (hub `meta` frame); null until it arrives. */
  const [availableSources, setAvailableSources] = useState<string[] | null>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const streamRef = useRef<PlatformLogStreamHandle | null>(null);

  const url = useMemo(
    () => buildApiUrl(`/platform/servers/${serverId}/logs/stream`),
    [serverId],
  );

  useEffect(() => {
    const handle = openPlatformLogStream(url, {
      onOpen: () => {
        setConnected(true);
        setGaveUp(false);
        setStatus("Live");
      },
      onMessage: (evt) => {
        try {
          const parsed = JSON.parse(evt.data);
          if (!parsed.data) return;
          // Merged streams tag each batch with its source; the hub also tags
          // agent-only (old agent) sessions, so every frame carries one.
          push(String(parsed.source || "agent"), String(parsed.data));
        } catch {
          /* ignore malformed frame */
        }
      },
      onLogError: (evt) => {
        try {
          const parsed = JSON.parse(String(evt.data || "{}"));
          if (parsed.message) setStatus(friendlyStreamError(String(parsed.message)));
        } catch {
          setStatus("Log stream failed");
        }
        setConnected(false);
      },
      onEnd: () => {
        setConnected(false);
        setStatus((prev) => (prev === "Live" ? "Disconnected" : prev));
      },
      onOffline: () => {
        setStatus("Connection lost — reconnecting…");
        setConnected(false);
      },
      onReset: () => {
        reset();
      },
      onMeta: (sources) => {
        setAvailableSources(sources);
      },
      onGiveUp: () => {
        setGaveUp(true);
        setStatus("Couldn't reach the server");
        setConnected(false);
      },
    });
    streamRef.current = handle;
    return () => {
      handle();
      streamRef.current = null;
    };
  }, [url, push, reset]);

  useEffect(() => {
    if (follow && preRef.current) preRef.current.scrollTop = preRef.current.scrollHeight;
  }, [entries, follow]);

  // Scrolling away from the bottom pauses follow so the log stops jumping
  // while you read; scrolling back to the bottom (or the Follow button)
  // resumes it.
  const onScroll = () => {
    const el = preRef.current;
    if (!el) return;
    setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
  };

  const jumpToBottom = () => {
    const el = preRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    setFollow(true);
  };

  const retry = () => {
    setGaveUp(false);
    setStatus("Connecting…");
    streamRef.current?.reopen();
  };

  // Source and tail selection are derived views — no stream involvement.
  const text = useMemo(() => {
    const joined = entries
      .filter((entry) => entry.source === source)
      .map((entry) => entry.text)
      .join("");
    return joined.split("\n").slice(-tail).join("\n");
  }, [entries, source, tail]);

  // Full log download comes from the server (last ~5,000 lines per source).
  // When the agent predates the fetch job, fall back to saving the on-screen
  // buffer instead of failing outright.
  const download = async () => {
    if (downloading) return;
    setDownloading(true);
    const fallback = (note: string) => {
      toast.info(note);
      saveTextFile(text, `${source}.log`);
    };
    try {
      const res = await fetch(
        buildApiUrl(`/platform/servers/${serverId}/logs/download?source=${encodeURIComponent(source)}`),
      );
      if (res.ok) {
        saveTextFile(await res.text(), `${source}.log`);
        return;
      }
      if (res.status === 501) {
        fallback("Agent is outdated — saved what's on screen. Reinstall the agent in Settings for the full log.");
      } else {
        fallback("Full log download failed — saved what's on screen.");
      }
    } catch {
      fallback("Full log download failed — saved what's on screen.");
    } finally {
      setDownloading(false);
    }
  };

  const sourceUnavailable = availableSources !== null && !availableSources.includes(source);
  const emptyCopy = text.length > 0
    ? null
    : sourceUnavailable
      // An unknown version means a fresh server still reporting in — the hub
      // promotes the session within moments. A known version missing a
      // source means an agent genuinely too old to stream it.
      ? agentVersion
        ? `This agent can't stream ${SOURCES.find((s) => s.id === source)?.label ?? source} logs yet. Reinstall the agent in Settings.`
        : "Log sources are still being detected — this fills in within a moment."
      : connected
        ? "Waiting for logs…"
        : status;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1">
        {SOURCES.map((item) => (
          <Button
            key={item.id}
            size="sm"
            type="button"
            variant={source === item.id ? "default" : "outline"}
            onClick={() => setSource(item.id)}
          >
            {item.label}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <span className={`size-2 rounded-full ${connected ? "bg-emerald-500" : "bg-muted-foreground/40"}`} />
          {connected ? "Live" : status}
          <select className="rounded-md border bg-background px-2 py-1" value={tail} onChange={(e) => setTail(Number(e.target.value))}>
            {TAIL_SIZES.map((n) => <option key={n} value={n}>tail {n}</option>)}
          </select>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant={follow ? "default" : "outline"} onClick={jumpToBottom}>
            {follow ? "Following" : "Follow"}
          </Button>
          {gaveUp && (
            <Button size="sm" variant="outline" onClick={retry}>
              Retry
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={downloading} onClick={() => void download()}>
            {downloading ? "Downloading…" : "Download"}
          </Button>
        </div>
      </div>
      <pre
        ref={preRef}
        onScroll={onScroll}
        className="rounded-lg overflow-auto bg-card p-4 text-xs font-mono ring-1 ring-foreground/10 whitespace-pre-wrap h-[520px] border-l-2 border-l-primary/40"
      >
        {text.length > 0 ? text : emptyCopy}
      </pre>
    </div>
  );
}
