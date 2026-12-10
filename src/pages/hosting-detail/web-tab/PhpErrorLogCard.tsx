import { useCallback, useEffect, useState } from "react";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import { Loader2, RefreshCw, Download } from "lucide-react";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";

interface Props {
  subscriptionId: string;
}

export default function PhpErrorLogCard({ subscriptionId }: Props) {
  const [log, setLog] = useState("");
  const [loading, setLoading] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(false);

  const load = useCallback(async () => {
    if (!subscriptionId) return;
    try {
      const data = await apiClient.get<{ log: string }>(`/hosting/web/${subscriptionId}/php/error-log`);
      setLog(data?.log ?? "");
    } catch {
      setLog("");
    } finally {
      setLoading(false);
    }
  }, [subscriptionId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(load, 10000);
    return () => clearInterval(interval);
  }, [autoRefresh, load]);

  const handleDownload = () => {
    const blob = new Blob([log], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "php-error.log";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <TerminalPanel title="PHP Error Log" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          Last 256KB of PHP error output.
        </p>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="rounded"
              />
              Auto-refresh
            </label>
            <Button variant="outline" size="sm" onClick={load} disabled={loading}>
              <RefreshCw className={cn("h-3 w-3 mr-1.5", loading && "animate-spin")} />Refresh
            </Button>
            <Button variant="outline" size="sm" onClick={handleDownload} disabled={!log}>
              <Download className="h-3 w-3 mr-1.5" />Download
            </Button>
          </div>
        </div></div>
      <div className="p-4 sm:p-5">
        {loading ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <pre className="bg-zinc-950 text-green-400 text-xs p-4 rounded-lg overflow-auto max-h-96 font-mono whitespace-pre-wrap break-all">
            {log || <span className="text-zinc-500">No error log entries found.</span>}
          </pre>
        )}
      </div>
    </TerminalPanel>
  );
}

function cn(...classes: (string | boolean | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}
