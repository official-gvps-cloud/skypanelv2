import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient, buildApiUrl } from "@/lib/api";
import { openPlatformLogStream } from "@/lib/platformLogStream";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/reui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { platformKeys, usePlatformDeployment } from "@/hooks/usePlatform";

const EMPTY_LOG_COPY =
  "No log captured for this deploy. Reinstall agent if this is an old server.";

const LIVE_STATUSES = new Set(["queued", "running"]);

function statusLabel(status?: string) {
  if (status === "queued") return "Queued";
  if (status === "running") return "Running";
  if (status === "succeeded") return "Succeeded";
  if (status === "failed") return "Failed";
  if (status === "cancelled") return "Cancelled";
  return status || "Unknown";
}

function badgeVariant(status?: string): "secondary" | "destructive" | "outline" {
  if (status === "failed") return "destructive";
  if (status === "succeeded") return "outline";
  return "secondary";
}

export default function DeployLogViewer({
  appId,
  deploymentId,
  onClose,
}: {
  appId: string;
  deploymentId: string | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { data } = usePlatformDeployment(deploymentId || undefined);
  const deployment = data?.deployment;
  const [lines, setLines] = useState<string[]>([]);
  const [connected, setConnected] = useState(false);
  const [follow, setFollow] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [streamEnded, setStreamEnded] = useState(false);
  const preRef = useRef<HTMLPreElement>(null);
  const endedRef = useRef(false);

  useEffect(() => {
    setLines([]);
    setConnected(false);
    setStreamError(null);
    setStreamEnded(false);
    endedRef.current = false;
    if (!appId || !deploymentId) return;

    const url = buildApiUrl(`/platform/apps/${appId}/deployments/${deploymentId}/logs/stream`);
    return openPlatformLogStream(url, {
      onOpen: () => setConnected(true),
      onMessage: (evt) => {
        try {
          const parsed = JSON.parse(evt.data);
          const chunk = parsed.data ? String(parsed.data) : "";
          if (!chunk) return;
          setLines((prev) => {
            if (prev.length === 1 && prev[0] === chunk) return prev;
            return [...prev.slice(-4000), chunk];
          });
        } catch { /* ignore malformed frame */ }
      },
      onLogError: (evt) => {
        try {
          const parsed = JSON.parse(String(evt.data || "{}"));
          if (parsed.message) setStreamError(String(parsed.message));
        } catch {
          setStreamError("Deploy log stream failed");
        }
      },
      onEnd: () => {
        endedRef.current = true;
        setConnected(false);
        setStreamEnded(true);
        setStreamError(null);
        void qc.invalidateQueries({ queryKey: platformKeys.deployment(deploymentId) });
        void qc.invalidateQueries({ queryKey: platformKeys.deployments(appId) });
      },
      onOffline: () => {
        if (endedRef.current) return;
        setConnected(false);
        setStreamError("Agent is offline");
      },
    });
  }, [appId, deploymentId, qc]);

  useEffect(() => {
    if (follow && preRef.current) preRef.current.scrollTop = preRef.current.scrollHeight;
  }, [lines, follow]);

  const text = lines.join("");
  const live = LIVE_STATUSES.has(String(deployment?.status || ""));
  const emptyCopy = text
    ? null
    : live && !streamEnded
      ? (connected ? "Waiting for deploy output…" : "Connecting…")
      : EMPTY_LOG_COPY;
  const errorText = deployment?.error_message || streamError;

  const copyLog = () => {
    if (!text) return;
    void navigator.clipboard.writeText(text);
    toast.success("Copied log");
  };

  const cancelDeploy = async () => {
    if (!deploymentId || deployment?.status !== "queued") return;
    try {
      await apiClient.post(`/platform/apps/${appId}/deployments/${deploymentId}/cancel`, {});
      toast.success("Deployment cancelled");
      void qc.invalidateQueries({ queryKey: platformKeys.deployment(deploymentId) });
      void qc.invalidateQueries({ queryKey: platformKeys.deployments(appId) });
    } catch (error: any) {
      toast.error(error?.message || "Cancel failed");
    }
  };

  return (
    <Sheet open={Boolean(deploymentId)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="overflow-hidden sm:max-w-2xl data-[side=right]:sm:max-w-2xl flex flex-col">
        <SheetHeader>
          <SheetTitle>Deployment log</SheetTitle>
          <SheetDescription>
            {deployment
              ? `${deployment.source}${deployment.commit_sha ? ` · ${String(deployment.commit_sha).slice(0, 7)}` : ""}`
              : "Loading deployment…"}
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4">
          <div className="flex items-center gap-2 text-xs">
            <span className={`size-2 rounded-full ${connected ? "bg-emerald-500" : "bg-muted-foreground/40"}`} />
            {connected ? "Live" : live ? "Connecting…" : "Saved log"}
            {deployment && <Badge variant={badgeVariant(deployment.status)}>{statusLabel(deployment.status)}</Badge>}
          </div>
          <div className="flex gap-2">
            {deployment?.status === "queued" && (
              <Button size="sm" variant="outline" onClick={() => void cancelDeploy()}>
                Cancel deploy
              </Button>
            )}
            <Button size="sm" variant={follow ? "default" : "outline"} onClick={() => setFollow((f) => !f)}>
              {follow ? "Following" : "Follow"}
            </Button>
            <Button size="sm" variant="outline" onClick={copyLog} disabled={!text}>
              Copy
            </Button>
          </div>
        </div>
        {errorText && (
          <div className="mx-4 text-xs text-destructive ring-1 ring-destructive/30 bg-destructive/5 px-3 py-2">
            {errorText}
          </div>
        )}
        <pre
          ref={preRef}
          className="rounded-lg mx-4 mb-4 flex-1 overflow-auto bg-card p-4 text-xs font-mono ring-1 ring-foreground/10 whitespace-pre-wrap min-h-[320px]"
        >
          {text || emptyCopy}
        </pre>
        {!text && !live && (
          <p className="px-4 pb-4 text-xs text-muted-foreground">
            Existing servers keep the old agent until you open Settings and choose Reinstall agent.
          </p>
        )}
      </SheetContent>
    </Sheet>
  );
}
