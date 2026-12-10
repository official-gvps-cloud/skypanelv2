import { lazy, Suspense, useCallback, useMemo, useState } from "react";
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
import { appTerminalServices } from "@/lib/platformEnvDefaults";

const AppExecTerminal = lazy(() => import("@/components/AppServers/AppExecTerminal"));

export default function AppConsoleTab({ app }: { app: any }) {
  const { user } = useAuth();
  const services = useMemo(() => appTerminalServices(app), [app]);
  const [service, setService] = useState(services[0] || "");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);

  const confirm = useCallback(async () => {
    if (!password.trim()) { setError("Password is required"); return; }
    if (user?.twoFactorEnabled && !totpCode.trim()) { setError("Authenticator or backup code is required"); return; }
    if (!user) { setError("Your session has expired. Please log in again."); return; }
    setLoading(true);
    try {
      await apiClient.post("/api/auth/verify-password", {
        password,
        ...(user.twoFactorEnabled ? { totpCode: totpCode.trim() } : {}),
      });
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
  }, [password, totpCode, user]);

  if (app.status !== "running") {
    return <p className="text-sm text-muted-foreground">Terminal is available once the app is running.</p>;
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Opens a shell inside this app. If the session is not interactive, reinstall the agent from the server Settings tab.
      </p>
      {services.length > 1 && (
        <div className="space-y-1 max-w-xs">
          <Label htmlFor="app-terminal-service">Other service</Label>
          <select
            id="app-terminal-service"
            className="w-full border bg-background px-3 py-2"
            value={service}
            onChange={(e) => { setService(e.target.value); setOpen(false); }}
            disabled={open}
          >
            {services.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </div>
      )}
      {!open ? (
        <Button onClick={() => { setConfirmOpen(true); setPassword(""); setTotpCode(""); setError(null); }}>
          <Terminal className="mr-2 h-4 w-4" />
          Open terminal
        </Button>
      ) : (
        <div className="h-[520px] rounded-lg border border-border border-l-2 border-l-primary/40">
          <Suspense fallback={<p className="p-4 text-sm">Loading terminal…</p>}>
            <AppExecTerminal appId={app.id} service={service || undefined} />
          </Suspense>
        </div>
      )}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Confirm password</DialogTitle>
            <DialogDescription>Confirm your account password before opening the app terminal.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="app-console-password">Password</Label>
            <Input
              id="app-console-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => { setPassword(e.target.value); setError(null); }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void confirm(); } }}
            />
            {user?.twoFactorEnabled ? (
              <>
                <Label htmlFor="app-console-totp">Authenticator or backup code</Label>
                <Input
                  id="app-console-totp"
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
