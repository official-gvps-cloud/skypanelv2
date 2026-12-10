import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { apiClient } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { AppManagerProps } from "./types";

interface JoomlaInfo {
  version?: string | null;
  siteUrl?: string | null;
  pluginCount?: number | null;
  userCount?: number | null;
}

interface JoomlaUser {
  id: string;
  username: string;
  name?: string | null;
  email: string;
  blocked?: boolean;
  superUser?: boolean;
}

/**
 * Single-installation Joomla manager. Extracted from the former JoomlaTab so
 * the Apps tab can host it as a drill-down view. Backend calls are unchanged:
 * `/hosting/joomla/:id/joomla/:appId/...`.
 */
export default function JoomlaAppManager({ subscriptionId, app }: AppManagerProps) {
  const appId = app.id;

  const [info, setInfo] = useState<JoomlaInfo>({});
  const [users, setUsers] = useState<JoomlaUser[]>([]);
  const [detailsLoading, setDetailsLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [creatingUser, setCreatingUser] = useState(false);

  const [editUserDialog, setEditUserDialog] = useState<{ user: JoomlaUser } | null>(null);
  const [editUsername, setEditUsername] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [updatingUser, setUpdatingUser] = useState(false);

  const loadAppDetails = useCallback(
    async () => {
      if (!subscriptionId) return;
      setDetailsLoading(true);
      try {
        const [infoRes, usersRes] = await Promise.all([
          apiClient.get<{ info?: JoomlaInfo }>(`/hosting/joomla/${subscriptionId}/joomla/${appId}/info`),
          apiClient.get<{ users?: JoomlaUser[] }>(`/hosting/joomla/${subscriptionId}/joomla/${appId}/users`),
        ]);
        setInfo(infoRes.info ?? {});
        setUsers(usersRes.users ?? []);
      } catch (err) {
        toast.errorDescribed("Failed to load Joomla details", err instanceof Error ? err.message : "Unknown error");
      } finally {
        setDetailsLoading(false);
      }
    },
    [subscriptionId, appId],
  );

  useEffect(() => {
    loadAppDetails();
  }, [loadAppDetails]);

  const handleCreateUser = async () => {
    if (!subscriptionId) return;
    if (!newUsername.trim() || !newEmail.trim() || !newPassword.trim()) {
      toast.critical("Username, email, and password are required");
      return;
    }
    setCreatingUser(true);
    try {
      await apiClient.post(`/hosting/joomla/${subscriptionId}/joomla/${appId}/users`, {
        username: newUsername.trim(),
        email: newEmail.trim(),
        password: newPassword,
      });
      toast.short("Joomla user created");
      setCreateUserOpen(false);
      await loadAppDetails();
    } catch (err) {
      toast.errorDescribed("Failed to create Joomla user", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setCreatingUser(false);
    }
  };

  const openEditUser = (user: JoomlaUser) => {
    setEditUserDialog({ user });
    setEditUsername(user.username);
    setEditEmail(user.email);
    setEditPassword("");
  };

  const closeEditUser = () => {
    setEditUserDialog(null);
    setEditPassword("");
  };

  const handleSaveEditUser = async () => {
    if (!subscriptionId || !editUserDialog) return;
    const { user } = editUserDialog;
    const payload: Record<string, string> = {};
    if (editUsername.trim() && editUsername.trim() !== user.username) payload.username = editUsername.trim();
    if (editEmail.trim() && editEmail.trim() !== user.email) payload.email = editEmail.trim();
    if (editPassword.trim()) payload.password = editPassword;
    if (Object.keys(payload).length === 0) {
      toast.critical("Change username, email, or set a new password");
      return;
    }

    setUpdatingUser(true);
    try {
      await apiClient.patch(`/hosting/joomla/${subscriptionId}/joomla/${appId}/users/${encodeURIComponent(user.username)}`, payload);
      toast.short("Joomla user updated");
      closeEditUser();
      await loadAppDetails();
    } catch (err) {
      toast.errorDescribed("Failed to update Joomla user", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setUpdatingUser(false);
    }
  };

  const handleDeleteUser = async (username: string) => {
    if (!subscriptionId) return;
    if (!confirm(`Delete Joomla user "${username}"?`)) return;
    setActionLoading(`user-${username}`);
    try {
      await apiClient.delete(`/hosting/joomla/${subscriptionId}/joomla/${appId}/users/${encodeURIComponent(username)}`);
      toast.short(`Joomla user "${username}" deleted`);
      await loadAppDetails();
    } catch (err) {
      toast.errorDescribed("Failed to delete Joomla user", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setActionLoading(null);
    }
  };

  const displayVersion = info.version ?? app.version;

  return (
    <TerminalPanel title="Joomla" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          <Globe className="h-3.5 w-3.5 text-primary" />
          Manage this Joomla installation
          {displayVersion && <Badge variant="outline" className="ml-1 text-[10px]">v{displayVersion}</Badge>}
        </p>
        <Button variant="outline" size="sm" onClick={() => loadAppDetails()} disabled={detailsLoading}>
          <RefreshCw className={cn("h-3 w-3 mr-1.5", detailsLoading && "animate-spin")} />Refresh
        </Button>
      </div>

      <div className="p-4 sm:p-5">
        {detailsLoading && users.length === 0 && Object.keys(info).length === 0 ? (
          <div className="flex items-center gap-2 py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            <span className="text-sm text-muted-foreground">Loading Joomla details...</span>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="border-l-2 border-l-primary/40">
                <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Version</CardTitle></CardHeader>
                <CardContent className="text-sm font-medium">{info.version ?? app.version ?? "Unknown"}</CardContent>
              </Card>
              <Card className="border-l-2 border-l-primary/40">
                <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Users</CardTitle></CardHeader>
                <CardContent className="text-sm font-medium">{info.userCount ?? users.length}</CardContent>
              </Card>
              <Card className="border-l-2 border-l-primary/40">
                <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Plugins</CardTitle></CardHeader>
                <CardContent className="text-sm font-medium">{info.pluginCount ?? 0}</CardContent>
              </Card>
              <Card className="border-l-2 border-l-primary/40">
                <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Site URL</CardTitle></CardHeader>
                <CardContent className="text-sm font-medium">
                  {info.siteUrl ? (
                    <a className="inline-flex items-center gap-1 text-primary hover:underline" href={info.siteUrl} target="_blank" rel="noreferrer">
                      Open site <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : "Unavailable"}
                </CardContent>
              </Card>
            </div>

            <Card className="border-l-2 border-l-primary/40">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Users className="h-4 w-4 text-muted-foreground" />Users
                  </CardTitle>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => loadAppDetails()} disabled={detailsLoading}>
                      <RefreshCw className={cn("h-3 w-3 mr-1", detailsLoading && "animate-spin")} />Refresh
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setCreateUserOpen(true)}>
                      <Plus className="h-3 w-3 mr-1" />Add User
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {users.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No users found.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Username</TableHead>
                        <TableHead>Name</TableHead>
                        <TableHead>Email</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {users.map((user) => (
                        <TableRow key={user.id || user.username}>
                          <TableCell className="font-medium">{user.username}</TableCell>
                          <TableCell>{user.name || "-"}</TableCell>
                          <TableCell>{user.email}</TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              <Badge variant={user.blocked ? "secondary" : "outline"} className="text-[10px] font-normal">
                                {user.blocked ? "Blocked" : <><CheckCircle2 className="mr-1 h-3 w-3" />Active</>}
                              </Badge>
                              {user.superUser && (
                                <Badge variant="default" className="text-[10px] font-normal">
                                  <ShieldCheck className="mr-1 h-3 w-3" />Super User
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button variant="ghost" size="sm" aria-label="Edit Joomla user" onClick={() => openEditUser(user)} disabled={updatingUser}>
                                <Pencil className="h-3 w-3" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label="Delete Joomla user"
                                onClick={() => handleDeleteUser(user.username)}
                                disabled={actionLoading === `user-${user.username}`}
                                className="text-destructive hover:text-destructive"
                              >
                                {actionLoading === `user-${user.username}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>

      <Dialog open={Boolean(editUserDialog)} onOpenChange={(open) => { if (!open) closeEditUser(); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Joomla User</DialogTitle>
            <DialogDescription>Update Joomla username, email, or password using documented Enhance endpoints.</DialogDescription>
          </DialogHeader>
          {editUserDialog ? (
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="joomla-edit-username">Username</Label>
                <Input id="joomla-edit-username" value={editUsername} onChange={(event) => setEditUsername(event.target.value)} autoComplete="off" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="joomla-edit-email">Email</Label>
                <Input id="joomla-edit-email" type="email" value={editEmail} onChange={(event) => setEditEmail(event.target.value)} autoComplete="off" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="joomla-edit-password">New password</Label>
                <Input id="joomla-edit-password" type="password" value={editPassword} onChange={(event) => setEditPassword(event.target.value)} placeholder="Leave blank to keep current" autoComplete="new-password" />
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={closeEditUser} disabled={updatingUser}>Cancel</Button>
            <Button size="sm" onClick={() => void handleSaveEditUser()} disabled={updatingUser}>
              {updatingUser && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={createUserOpen} onOpenChange={setCreateUserOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Create Joomla User</DialogTitle>
            <DialogDescription>Add a Joomla user with the documented username, email, and password fields.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Username</Label>
              <Input value={newUsername} onChange={(event) => setNewUsername(event.target.value)} placeholder="admin" />
            </div>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input type="email" value={newEmail} onChange={(event) => setNewEmail(event.target.value)} placeholder="user@example.com" />
            </div>
            <div className="space-y-2">
              <Label>Password</Label>
              <Input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="Password" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setCreateUserOpen(false)} disabled={creatingUser}>Cancel</Button>
            <Button size="sm" onClick={handleCreateUser} disabled={creatingUser}>
              {creatingUser && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TerminalPanel>
  );
}
