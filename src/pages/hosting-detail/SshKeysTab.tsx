import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import {
  Loader2,
  RefreshCw,
  Trash2,
  Plus,
  Key,
  Pencil,
  Lock,
} from "lucide-react";
import { apiClient } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { IconStack } from "@/components/shared/icon-stack";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import { isSshAwaitingFirstBackup, setHostingFirstBackup } from "@/lib/hostingTabs";

interface SshKey {
  id: string;
  name?: string;
  fingerprint?: string;
  createdAt?: string;
}

interface SshKeysTabProps {
  subscriptionId: string;
}

export default function SshKeysTab({ subscriptionId }: SshKeysTabProps) {
  const [keys, setKeys] = useState<SshKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notReady, setNotReady] = useState(false);
  const [awaitingBackup, setAwaitingBackup] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [keyName, setKeyName] = useState("");
  const [publicKey, setPublicKey] = useState("");
  const [creating, setCreating] = useState(false);
  const [editKey, setEditKey] = useState<SshKey | null>(null);
  const [editName, setEditName] = useState("");
  const [editPublicKey, setEditPublicKey] = useState("");
  const [sshPassword, setSshPassword] = useState("");
  const [passwordOpen, setPasswordOpen] = useState(false);

  const loadData = useCallback(async () => {
    if (!subscriptionId) return;
    setRefreshing(true);
    setError(null);
    setNotReady(false);
    setAwaitingBackup(false);
    try {
      const data = await apiClient.get<{ keys?: SshKey[] }>(`/hosting/ssh/${subscriptionId}/ssh-keys?sanitize=true`);
      setKeys(data.keys ?? []);
    } catch (err: any) {
      // Enhance returns a 4xx when the website's SSH daemon (PhpCd ssh flag)
      // isn't active yet — common on fresh plans until provisioning completes.
      // Surface this as an informational state rather than a hard error.
      // A 409 ssh_awaiting_first_backup is a separate gate: SSH is hidden until
      // the first restorable backup exists (race if the tab mounted early).
      const status = err?.status;
      const msg = String(err?.message ?? "");
      const isNotReady =
        typeof status === "number" &&
        status >= 400 &&
        status < 500 &&
        /ssh|provision|php|not.{0,4}ready|not.{0,4}enabled|daemon/i.test(msg);
      if (isSshAwaitingFirstBackup(err)) {
        setHostingFirstBackup(subscriptionId, false);
        setAwaitingBackup(true);
      } else if (isNotReady) {
        setNotReady(true);
      } else {
        setError(err instanceof Error ? err.message : "Failed to load SSH keys");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [subscriptionId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreate = async () => {
    if (!subscriptionId) return;
    if (!publicKey.trim()) { toast.error("Public key is required"); return; }
    setCreating(true);
    try {
      await apiClient.post(`/hosting/ssh/${subscriptionId}/ssh-keys`, {
        name: keyName.trim() || undefined,
        publicKey: publicKey.trim(),
      });
      toast.short("SSH key added");
      setKeyName("");
      setPublicKey("");
      setDialogOpen(false);
      await loadData();
    } catch (err) {
      if (isSshAwaitingFirstBackup(err)) {
        setHostingFirstBackup(subscriptionId, false);
      }
      toast.errorDescribed("Failed to add SSH key", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (keyId: string) => {
    if (!subscriptionId) return;
    if (!confirm("Delete this SSH key?")) return;
    setActionLoading(keyId);
    try {
      await apiClient.delete(`/hosting/ssh/${subscriptionId}/ssh-keys/${keyId}`);
      toast.short("SSH key deleted");
      await loadData();
    } catch (err) {
      if (isSshAwaitingFirstBackup(err)) {
        setHostingFirstBackup(subscriptionId, false);
      }
      toast.errorDescribed("Failed to delete SSH key", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setActionLoading(null);
    }
  };

  const openEdit = (key: SshKey) => {
    setEditKey(key);
    setEditName(key.name ?? "");
    setEditPublicKey("");
  };

  const handleUpdate = async () => {
    if (!subscriptionId || !editKey) return;
    setActionLoading(editKey.id);
    try {
      await apiClient.patch(`/hosting/ssh/${subscriptionId}/ssh-keys/${editKey.id}`, {
        name: editName.trim() || undefined,
        value: editPublicKey.trim() || undefined,
      });
      toast.short("SSH key updated");
      setEditKey(null);
      await loadData();
    } catch (err) {
      if (isSshAwaitingFirstBackup(err)) {
        setHostingFirstBackup(subscriptionId, false);
      }
      toast.errorDescribed("Failed to update SSH key", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setActionLoading(null);
    }
  };

  const handleSetPassword = async () => {
    if (!subscriptionId || !sshPassword.trim()) return;
    setActionLoading("ssh-password");
    try {
      const work = apiClient.post(`/hosting/ssh/${subscriptionId}/ssh-password`, { newPassword: sshPassword });
      toast.promise(work, {
        loading: "Updating SSH password…",
        success: "SSH password updated",
        error: (e: any) => e?.message || "Failed to set SSH password",
      });
      await work;
      setSshPassword("");
      setPasswordOpen(false);
    } catch (err) {
      if (isSshAwaitingFirstBackup(err)) {
        setHostingFirstBackup(subscriptionId, false);
      }
      // error already toasted by promise helper
    } finally {
      setActionLoading(null);
    }
  };

  if (loading) {
    return (
      <TerminalPanel title="SSH Keys" prompt="$">
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          <span className="ml-2 text-sm text-muted-foreground">Loading SSH keys...</span>
        </div>
      </TerminalPanel>
    );
  }

  if (awaitingBackup || notReady) {
    return (
      <TerminalPanel title="SSH Keys" prompt="$">
        <div className="px-6 py-8 text-center">
          <Key className="mx-auto mb-3 h-8 w-8 text-muted-foreground/60" />
          <p className="text-sm text-muted-foreground mb-1">SSH access is being prepared for this website.</p>
          <p className="text-xs text-muted-foreground/70 mb-4">
            {awaitingBackup
              ? "It will become available after the first backup completes."
              : "It will become available once provisioning completes."}
          </p>
          <Button variant="outline" size="sm" onClick={loadData} disabled={refreshing}>
            <RefreshCw className={cn("h-3 w-3 mr-1.5", refreshing && "animate-spin")} />Check Again
          </Button>
        </div>
      </TerminalPanel>
    );
  }

  if (error) {
    return (
      <TerminalPanel title="SSH Keys" prompt="$">
        <div className="px-6 py-8 text-center">
          <p className="text-sm text-muted-foreground mb-3">{error}</p>
          <Button variant="outline" size="sm" onClick={loadData}>
            <RefreshCw className="h-3 w-3 mr-1.5" />Retry
          </Button>
        </div>
      </TerminalPanel>
    );
  }

  return (
    <TerminalPanel title="SSH Keys" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          <Key className="h-3.5 w-3.5 text-primary" />
          Manage SSH access keys for this website.
        </p>
        <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={loadData} disabled={refreshing}>
              <RefreshCw className={cn("h-3 w-3 mr-1.5", refreshing && "animate-spin")} />Refresh
            </Button>
            <Button size="sm" onClick={() => setDialogOpen(true)}>
              <Plus className="h-4 w-4 mr-1" />Add Key
            </Button>
            <Button variant="outline" size="sm" onClick={() => setPasswordOpen(true)}>
              <Lock className="h-4 w-4 mr-1" />SSH Password
            </Button>
        </div>
      </div>

      <div className="p-4 sm:p-5">
        {keys.length === 0 ? (
          <div className="text-center py-8">
            <IconStack aria-hidden="true" className="mx-auto mb-3 h-24 w-22 text-primary">
              <Key className="size-5 text-primary" />
            </IconStack>
            <p className="text-sm text-muted-foreground">No SSH keys found.</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Fingerprint</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {keys.map((key) => (
                <TableRow key={key.id}>
                  <TableCell className="font-medium">{key.name || "—"}</TableCell>
                  <TableCell className="font-mono text-xs">{key.fingerprint || "—"}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button variant="ghost" size="sm" onClick={() => openEdit(key)}>
                        <Pencil className="h-3 w-3" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDelete(key.id)}
                        disabled={actionLoading === key.id}
                        className="text-destructive hover:text-destructive"
                      >
                        {actionLoading === key.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {/* Add SSH Key Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add SSH Key</DialogTitle>
            <DialogDescription>Paste your public key to grant SSH access.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Name (optional)</Label>
              <Input value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="My Laptop" />
            </div>
            <div className="space-y-2">
              <Label>Public Key</Label>
              <textarea
                className="flex min-h-[100px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 font-mono"
                value={publicKey}
                onChange={(e) => setPublicKey(e.target.value)}
                placeholder="ssh-rsa AAAA..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={handleCreate} disabled={creating || !publicKey.trim()}>
              {creating && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}Add Key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editKey} onOpenChange={(open) => !open && setEditKey(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit SSH Key</DialogTitle>
            <DialogDescription>Rename this key or replace its public key value.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Name</Label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="My Laptop" />
            </div>
            <div className="space-y-2">
              <Label>New Public Key (optional)</Label>
              <textarea
                className="flex min-h-[100px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 font-mono"
                value={editPublicKey}
                onChange={(e) => setEditPublicKey(e.target.value)}
                placeholder="Leave blank to keep current key"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setEditKey(null)}>Cancel</Button>
            <Button size="sm" onClick={handleUpdate} disabled={actionLoading === editKey?.id}>
              {actionLoading === editKey?.id && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={passwordOpen} onOpenChange={setPasswordOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Set SSH Password</DialogTitle>
            <DialogDescription>Authorize or replace password access for the website Unix user.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label>New Password</Label>
            <Input type="password" value={sshPassword} onChange={(e) => setSshPassword(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setPasswordOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={handleSetPassword} disabled={!sshPassword.trim() || actionLoading === "ssh-password"}>
              {actionLoading === "ssh-password" && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}Set Password
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TerminalPanel>
  );
}
