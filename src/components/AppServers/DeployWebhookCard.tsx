import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, RotateCw, Trash2 } from "lucide-react";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { platformKeys, usePlatformDeployWebhook } from "@/hooks/usePlatform";

function formatWhen(value: string | null | undefined) {
  if (!value) return "never";
  return new Date(value).toLocaleString();
}

export default function DeployWebhookCard({ appId }: { appId: string }) {
  const qc = useQueryClient();
  const { data: webhook, isLoading } = usePlatformDeployWebhook(appId);
  const [rotatedToken, setRotatedToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState<"rotate" | "revoke" | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: platformKeys.deployWebhook(appId) });

  const copy = async (value: string, what: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${what} copied`);
    } catch {
      toast.error("Copy failed");
    }
  };

  const rotateToken = async () => {
    setBusy(true);
    try {
      const res = (await apiClient.post(`/platform/apps/${appId}/deploy-webhook/rotate`, {})) as {
        token: string;
        url: string;
      };
      setRotatedToken(res.token);
      toast.success(webhook?.enabled ? "Token rotated" : "Token generated");
      await refresh();
    } catch (error: any) {
      toast.error(error?.message || "Failed to rotate token");
    } finally {
      setBusy(false);
      setConfirmOpen(null);
    }
  };

  const revoke = async () => {
    setBusy(true);
    try {
      await apiClient.delete(`/platform/apps/${appId}/deploy-webhook`);
      toast.success("Deploy webhook revoked");
      await refresh();
    } catch (error: any) {
      toast.error(error?.message || "Failed to revoke webhook");
    } finally {
      setBusy(false);
      setConfirmOpen(null);
    }
  };

  const enabled = Boolean(webhook?.enabled);
  const curlSnippet = `curl -X POST -H "Authorization: Bearer <token>" ${webhook?.url ?? ""}`;

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-medium">Deploy webhook</h3>
      <p className="text-xs text-muted-foreground">
        Trigger a redeploy of this app from any CI system with a single authenticated POST. The token
        is shown only once when generated or rotated.
      </p>

      {isLoading ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : (
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-xs font-medium">Webhook URL</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 truncate bg-muted px-2 py-1.5 font-mono text-xs">
                {webhook?.url || `…/api/platform/deploy/${appId}`}
              </code>
              {webhook?.url && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void copy(webhook.url, "Webhook URL")}
                >
                  <Copy />
                </Button>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <p className="text-xs font-medium">Token</p>
            {enabled ? (
              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 bg-muted px-2 py-1.5 font-mono text-xs">
                  ••••••••••••••••
                </code>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmOpen("rotate")}
                >
                  <RotateCw /> Rotate
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  onClick={() => setConfirmOpen("revoke")}
                >
                  <Trash2 /> Revoke
                </Button>
              </div>
            ) : (
              <Button size="sm" disabled={busy} onClick={() => void rotateToken()}>
                Generate token
              </Button>
            )}
          </div>

          {enabled && (
            <div className="space-y-1 text-xs text-muted-foreground">
              <p>Created {formatWhen(webhook?.createdAt)} · Rotated {formatWhen(webhook?.rotatedAt)} · Last used {formatWhen(webhook?.lastUsedAt)}</p>
            </div>
          )}

          <div className="space-y-1">
            <p className="text-xs font-medium">Example</p>
            <pre className="overflow-x-auto bg-muted px-2 py-2 font-mono text-xs whitespace-pre-wrap">
              {curlSnippet}
            </pre>
          </div>
        </div>
      )}

      <Dialog open={confirmOpen === "rotate"} onOpenChange={(open) => !open && setConfirmOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rotate deploy token?</DialogTitle>
            <DialogDescription>
              The current token stops working immediately. The new token is shown only once — update
              your CI configuration right after rotating.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(null)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => void rotateToken()}>
              {busy ? "Rotating…" : "Rotate token"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmOpen === "revoke"} onOpenChange={(open) => !open && setConfirmOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revoke deploy webhook?</DialogTitle>
            <DialogDescription>
              The token is deleted and webhook deploys stop working. You can generate a new token at
              any time.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void revoke()}>
              {busy ? "Revoking…" : "Revoke"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(rotatedToken)}
        onOpenChange={(open) => {
          if (!open) {
            setRotatedToken(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Your deploy token</DialogTitle>
            <DialogDescription>
              Copy it now — it is shown only this once and cannot be recovered.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
            <code className="flex-1 min-w-0 break-all bg-muted px-2 py-1.5 font-mono text-xs">
              {rotatedToken}
            </code>
            <Button
              size="sm"
              variant="outline"
              onClick={() => rotatedToken && void copy(rotatedToken, "Token")}
            >
              <Copy />
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setRotatedToken(null)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
