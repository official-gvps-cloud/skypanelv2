import { lazy, Suspense, useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Terminal } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePlatformApps } from "@/hooks/usePlatform";

const SSHTerminal = lazy(() =>
  import("@/components/VPS/SSHTerminal").then((m) => ({ default: m.SSHTerminal })),
);

export default function AppServerSshTab({ server }: { server: any }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data } = usePlatformApps(server.id);
  const runningApps = ((data?.apps ?? []) as Array<{ id: string; name: string; status: string }>)
    .filter((app) => app.status === "running");
  const [appId, setAppId] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [sshInstanceId, setSshInstanceId] = useState("");

  const selectedAppId = appId || runningApps[0]?.id || "";

  const confirm = useCallback(async () => {
    if (!password.trim()) {
      setError("Password is required");
      return;
    }
    if (user?.twoFactorEnabled && !totpCode.trim()) {
      setError("Authenticator or backup code is required");
      return;
    }
    if (!user) {
      setError("Your session has expired. Please log in again.");
      return;
    }
    setLoading(true);
    try {
      await apiClient.post("/api/auth/verify-password", {
        password,
        ...(user.twoFactorEnabled ? { totpCode: totpCode.trim() } : {}),
      });
      const target = (await apiClient.get(`/platform/servers/${server.id}/ssh-target`)) as { instanceId: string };
      if (!target?.instanceId) {
        setError("SSH is available after the server exists.");
        return;
      }
      setSshInstanceId(target.instanceId);
      setConfirmOpen(false);
      setPassword("");
      setTotpCode("");
      setError(null);
      setOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to verify password.");
    } finally {
      setLoading(false);
    }
  }, [password, totpCode, user, server.id]);

  return (
    <div className="space-y-6">
      <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10 space-y-3">
        <div>
          <div className="text-sm font-medium">An application</div>
          <p className="text-sm text-muted-foreground">
            Open a terminal inside a running app. This is the usual path.
          </p>
        </div>
        {runningApps.length === 0 ? (
          <p className="text-sm text-muted-foreground">No running apps on this server yet.</p>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1 min-w-[220px]">
              <Label htmlFor="ssh-app-picker">App</Label>
              <select
                id="ssh-app-picker"
                className="w-full border bg-background px-3 py-2"
                value={selectedAppId}
                onChange={(e) => setAppId(e.target.value)}
              >
                {runningApps.map((app) => (
                  <option key={app.id} value={app.id}>{app.name}</option>
                ))}
              </select>
            </div>
            <Button
              disabled={!selectedAppId}
              onClick={() => navigate(`/app-platform/${server.id}/apps/${selectedAppId}/terminal`)}
            >
              <Terminal className="mr-2 h-4 w-4" />
              Open terminal
            </Button>
          </div>
        )}
      </div>

      <div className="rounded-lg border-l-2 border-l-destructive/40 bg-card p-4 ring-1 ring-foreground/10 space-y-3">
        <div>
          <div className="text-sm font-medium">This server</div>
          <p className="text-sm text-muted-foreground">
            Root SSH for recovery. Changing Docker or Caddy can break apps — use Reinstall agent in Settings if you do.
          </p>
        </div>
        {!server.ssh_ready && !server.vps_instance_id ? (
          <p className="text-sm text-muted-foreground">
            SSH is available after the server exists. Wait for provisioning to finish.
          </p>
        ) : !open ? (
          <Button
            variant="outline"
            onClick={() => { setConfirmOpen(true); setPassword(""); setTotpCode(""); setError(null); }}
          >
            <Terminal className="mr-2 h-4 w-4" />
            Launch server SSH
          </Button>
        ) : (
          <div className="h-[520px] ring-1 ring-foreground/10">
            <Suspense fallback={<p className="p-4 text-sm">Loading SSH…</p>}>
              <SSHTerminal instanceId={sshInstanceId} fitContainer />
            </Suspense>
          </div>
        )}
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Confirm password</DialogTitle>
            <DialogDescription>
              Confirm your account password before launching the server SSH console.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="platform-ssh-password">Password</Label>
            <Input
              id="platform-ssh-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => { setPassword(e.target.value); setError(null); }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void confirm(); } }}
            />
            {user?.twoFactorEnabled ? (
              <>
                <Label htmlFor="platform-ssh-totp">Authenticator or backup code</Label>
                <Input
                  id="platform-ssh-totp"
                  type="text"
                  autoComplete="one-time-code"
                  placeholder="6-digit or xxxx-xxxx"
                  value={totpCode}
                  onChange={(e) => { setTotpCode(e.target.value); setError(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void confirm(); } }}
                />
              </>
            ) : null}
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button
              disabled={loading || !password.trim() || (Boolean(user?.twoFactorEnabled) && !totpCode.trim())}
              onClick={() => void confirm()}
            >
              {loading ? "Verifying…" : "Confirm & open"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
