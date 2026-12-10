import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { toast } from "@/lib/toast";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SecurityWorkspaceFrame } from "@/components/admin/security/SecurityWorkspaceFrame";

export interface SecurityParitySettings {
  require_2fa_clients: boolean;
  require_2fa_admins: boolean;
  admin_ip_allowlist: string[];
  panel_backup_enabled: boolean;
  panel_backup_destination: string;
  panel_backup_command: string;
  panel_backup_last_run_at: string | null;
  panel_backup_last_status: string | null;
  panel_backup_last_error: string | null;
  panel_backup_last_path: string | null;
}

const EMPTY_SETTINGS: SecurityParitySettings = {
  require_2fa_clients: false,
  require_2fa_admins: false,
  admin_ip_allowlist: [],
  panel_backup_enabled: false,
  panel_backup_destination: "",
  panel_backup_command: "",
  panel_backup_last_run_at: null,
  panel_backup_last_status: null,
  panel_backup_last_error: null,
  panel_backup_last_path: null,
};

export function SecurityParityPanel() {
  const [settings, setSettings] = useState<SecurityParitySettings>(EMPTY_SETTINGS);
  const [allowlistText, setAllowlistText] = useState("");
  const [clientIp, setClientIp] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [runningBackup, setRunningBackup] = useState(false);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiClient.get<{
        settings?: SecurityParitySettings;
        clientIp?: string;
      }>("/api/admin/security-parity");
      const next = data.settings ?? EMPTY_SETTINGS;
      setSettings(next);
      setAllowlistText(next.admin_ip_allowlist.join("\n"));
      setClientIp(data.clientIp ?? "");
    } catch (error: any) {
      toast.error(error?.message ?? "Failed to load security parity settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const saveSettings = useCallback(async () => {
    setSaving(true);
    try {
      const work = (async () => {
        const data = await apiClient.put<{
          settings?: SecurityParitySettings;
          clientIp?: string;
        }>("/api/admin/security-parity", {
          require_2fa_clients: settings.require_2fa_clients,
          require_2fa_admins: settings.require_2fa_admins,
          admin_ip_allowlist: allowlistText,
          panel_backup_enabled: settings.panel_backup_enabled,
          panel_backup_destination: settings.panel_backup_destination,
          panel_backup_command: settings.panel_backup_command,
        });
        const next = data.settings ?? settings;
        setSettings(next);
        setAllowlistText(next.admin_ip_allowlist.join("\n"));
        if (data.clientIp) setClientIp(data.clientIp);
      })();
      toast.promise(work, {
        loading: "Saving security settings…",
        success: "Security settings saved",
        error: (e: any) => e?.message ?? "Failed to save security settings",
      });
      await work;
    } catch {
      // toast.promise already surfaced
    } finally {
      setSaving(false);
    }
  }, [allowlistText, settings]);

  const runBackup = useCallback(async () => {
    setRunningBackup(true);
    try {
      const work = (async () => {
        await apiClient.post("/api/admin/security-parity/backup/run");
        await loadSettings();
      })();
      toast.promise(work, {
        loading: "Running panel backup…",
        success: "Backup finished",
        error: (e: any) => e?.message ?? "Backup did not run",
      });
      await work;
    } catch {
      // toast.promise already surfaced
    } finally {
      setRunningBackup(false);
    }
  }, [loadSettings]);

  return (
    <div className="space-y-4">
      <SecurityWorkspaceFrame
        title="Access policy"
        description="Require 2FA and optionally lock admin sessions to known IPs. Empty allowlist means no IP restriction. 2FA is enforced only after you enable a toggle."
      >
        <div className="space-y-6 p-4 md:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <Label htmlFor="require-2fa-clients">Require 2FA for customers</Label>
              <p className="text-sm text-muted-foreground">
                Signed-in customers must enroll an authenticator app before using the portal.
              </p>
            </div>
            <Switch
              id="require-2fa-clients"
              checked={settings.require_2fa_clients}
              disabled={loading || saving}
              onCheckedChange={(checked) =>
                setSettings((current) => ({ ...current, require_2fa_clients: checked }))
              }
            />
          </div>
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <Label htmlFor="require-2fa-admins">Require 2FA for admins</Label>
              <p className="text-sm text-muted-foreground">
                Admin accounts must enroll 2FA. You can still finish setup at Settings → Security.
              </p>
            </div>
            <Switch
              id="require-2fa-admins"
              checked={settings.require_2fa_admins}
              disabled={loading || saving}
              onCheckedChange={(checked) =>
                setSettings((current) => ({ ...current, require_2fa_admins: checked }))
              }
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="admin-ip-allowlist">Admin IP allowlist</Label>
            <p className="text-sm text-muted-foreground">
              One IPv4/IPv6 address or CIDR per line. Leave empty to allow every IP.
              {clientIp ? ` This request is from ${clientIp}.` : ""}
            </p>
            <Textarea
              id="admin-ip-allowlist"
              className="min-h-28 font-mono text-sm"
              placeholder={"203.0.113.10\n10.0.0.0/8"}
              value={allowlistText}
              disabled={loading || saving}
              onChange={(event) => setAllowlistText(event.target.value)}
            />
          </div>
        </div>
      </SecurityWorkspaceFrame>

      <SecurityWorkspaceFrame
        title="Panel database backup"
        description="Conservative first version: pg_dump to a local path, or an operator command. Remote databases are refused unless PANEL_BACKUP_ALLOW_REMOTE is set."
      >
        <div className="space-y-6 p-4 md:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <Label htmlFor="panel-backup-enabled">Enable scheduled backup</Label>
              <p className="text-sm text-muted-foreground">
                Runs on the API process interval (default 24h) when startup side effects are on.
              </p>
            </div>
            <Switch
              id="panel-backup-enabled"
              checked={settings.panel_backup_enabled}
              disabled={loading || saving}
              onCheckedChange={(checked) =>
                setSettings((current) => ({ ...current, panel_backup_enabled: checked }))
              }
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="panel-backup-destination">Destination path</Label>
            <Input
              id="panel-backup-destination"
              className="font-mono"
              placeholder="/var/backups/skypanel"
              value={settings.panel_backup_destination}
              disabled={loading || saving}
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  panel_backup_destination: event.target.value,
                }))
              }
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="panel-backup-command">Optional command</Label>
            <Input
              id="panel-backup-command"
              className="font-mono"
              placeholder="Leave empty to run pg_dump"
              value={settings.panel_backup_command}
              disabled={loading || saving}
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  panel_backup_command: event.target.value,
                }))
              }
            />
          </div>
          <div className="space-y-1 text-sm text-muted-foreground">
            <p>
              Last run: {settings.panel_backup_last_run_at ?? "never"}{" "}
              {settings.panel_backup_last_status ? `(${settings.panel_backup_last_status})` : ""}
            </p>
            {settings.panel_backup_last_path ? (
              <p className="font-mono text-xs">{settings.panel_backup_last_path}</p>
            ) : null}
            {settings.panel_backup_last_error ? (
              <p className="text-amber-600">{settings.panel_backup_last_error}</p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => void saveSettings()}
              disabled={loading || saving}
            >
              <ShieldCheck className="mr-2 size-4" />
              Save access & backup
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void runBackup()}
              disabled={loading || runningBackup}
            >
              Run backup now
            </Button>
          </div>
        </div>
      </SecurityWorkspaceFrame>
    </div>
  );
}
