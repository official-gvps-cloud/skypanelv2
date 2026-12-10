import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { TERMINAL_THEMES } from "@/lib/terminalThemes";

function consoleWsUrl(appId: string, service?: string, cols?: number, rows?: number): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const params = new URLSearchParams();
  if (service) params.set("service", service);
  if (cols) params.set("cols", String(cols));
  if (rows) params.set("rows", String(rows));
  const qs = params.toString();
  return `${protocol}//${window.location.host}/api/platform/console/${encodeURIComponent(appId)}${qs ? `?${qs}` : ""}`;
}

export default function AppExecTerminal({
  appId,
  service,
}: {
  appId: string;
  service?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const disposedRef = useRef(false);
  const [status, setStatus] = useState<"connecting" | "connected" | "closed">("connecting");

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    disposedRef.current = false;

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 14,
      cols: 120,
      rows: 30,
      theme: TERMINAL_THEMES.matrix,
      fontFamily: '"Geist Mono Variable", ui-monospace, Menlo, Monaco, "Courier New", monospace',
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(container);
    termRef.current = term;
    fitAddonRef.current = fitAddon;
    requestAnimationFrame(() => {
      if (!disposedRef.current) {
        try { fitAddon.fit(); } catch { /* zero-size */ }
      }
    });

    const ws = new WebSocket(consoleWsUrl(appId, service, term.cols, term.rows));
    wsRef.current = ws;
    ws.addEventListener("open", () => setStatus("connected"));
    ws.addEventListener("message", (evt) => {
      try {
        const msg = JSON.parse(String(evt.data));
        if (msg.type === "data" && typeof msg.data === "string") term.write(msg.data);
        if (msg.type === "exit") {
          term.writeln(`\r\n[session ended, code ${msg.code ?? "?"}]\r\n`);
          setStatus("closed");
        }
        if (msg.type === "error") term.writeln(`\r\n[${msg.message || "error"}]\r\n`);
      } catch { /* ignore */ }
    });
    ws.addEventListener("close", () => setStatus("closed"));
    ws.addEventListener("error", () => setStatus("closed"));

    const input = term.onData((data) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "input", data }));
      }
    });

    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const onResize = () => {
      if (disposedRef.current) return;
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (disposedRef.current) return;
        try { fitAddon.fit(); } catch { /* ignore */ }
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
        }
      }, 100);
    };
    const observer = new ResizeObserver(onResize);
    observer.observe(container);

    return () => {
      disposedRef.current = true;
      if (resizeTimer) clearTimeout(resizeTimer);
      observer.disconnect();
      input.dispose();
      ws.close();
      wsRef.current = null;
      term.dispose();
      termRef.current = null;
    };
  }, [appId, service]);

  return (
    <div className="flex h-full min-h-[420px] flex-col">
      <div className="flex items-center gap-2 border-b border-foreground/10 bg-black px-3 py-1.5 text-xs text-zinc-400">
        <span className={`size-2 rounded-full ${status === "connected" ? "bg-emerald-500" : "bg-zinc-500"}`} />
        {status === "connected" ? "Connected" : status === "connecting" ? "Connecting…" : "Disconnected"}
        {service ? <span className="font-mono">· {service}</span> : null}
      </div>
      <div ref={containerRef} className="min-h-0 flex-1 bg-black p-2" />
    </div>
  );
}
