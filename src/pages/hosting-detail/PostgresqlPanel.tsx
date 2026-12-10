import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import {
  Loader2,
  RefreshCw,
  Trash2,
  Plus,
  Database,
  UserCircle,
  Pencil,
  KeyRound,
  Wand2,
  Copy,
  Check,
} from "lucide-react";
import { apiClient } from "@/lib/api";
import { generatePasswordWithSpecial } from "@/lib/generatePassword";
import { formatDatabaseUsage, isDatabaseLimitReached } from "@/lib/hostingDatabaseLimit";
import type { DatabaseLimit } from "@/lib/hostingDatabaseLimit";
import DatabaseConnectionInfo from "./DatabaseConnectionInfo";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface PostgresqlDatabase {
  id?: string | null;
  name: string;
  size: number;
  createdAt?: string | null;
}

interface PostgresqlUser {
  username: string;
  privs: string[];
  createdAt?: string | null;
}

interface PostgresqlPanelProps {
  subscriptionId: string;
  tcpIp?: string | null;
  unixUser?: string | null;
  limit?: DatabaseLimit | null;
}

function formatDatabaseSize(size: number | null | undefined): string {
  const value = Number(size ?? 0);
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(2)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(2)} KB`;
  return `${value} B`;
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

export default function PostgresqlPanel({ subscriptionId, tcpIp, unixUser, limit }: PostgresqlPanelProps) {
  const [databases, setDatabases] = useState<PostgresqlDatabase[]>([]);
  const [users, setUsers] = useState<PostgresqlUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dbActionLoading, setDbActionLoading] = useState<string | null>(null);
  const [userActionLoading, setUserActionLoading] = useState<string | null>(null);

  const [dbDialogOpen, setDbDialogOpen] = useState(false);
  const [newDbName, setNewDbName] = useState("");
  const [creatingDb, setCreatingDb] = useState(false);

  const [userDialogOpen, setUserDialogOpen] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [creatingUser, setCreatingUser] = useState(false);

  const [editUserOpen, setEditUserOpen] = useState(false);
  const [editUsername, setEditUsername] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [savingUser, setSavingUser] = useState(false);

  const [accessOpen, setAccessOpen] = useState(false);
  const [accessUser, setAccessUser] = useState<PostgresqlUser | null>(null);
  const [accessSelection, setAccessSelection] = useState<Set<string>>(new Set());
  const [accessLoading, setAccessLoading] = useState(false);

  const [copiedField, setCopiedField] = useState<string | null>(null);

  const base = `/hosting/postgresql/${subscriptionId}`;

  const handleCopyPassword = async (value: string, field: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 1500);
    } catch {
      toast.error("Failed to copy to clipboard");
    }
  };

  const loadAll = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    try {
      setError(null);
      const [dbsRes, usersRes] = await Promise.all([
        apiClient.get<{ databases: PostgresqlDatabase[] }>(`${base}/postgresql-dbs`),
        apiClient.get<{ users: PostgresqlUser[] }>(`${base}/postgresql-users`),
      ]);
      setDatabases(Array.isArray(dbsRes?.databases) ? dbsRes.databases : []);
      setUsers(Array.isArray(usersRes?.users) ? usersRes.users : []);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load PostgreSQL data";
      if (!opts?.silent) setError(message);
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadAll({ silent: true });
    setRefreshing(false);
  };

  const handleCreateDb = async () => {
    const name = newDbName.trim();
    if (!name) {
      toast.error("Database name is required");
      return;
    }
    if (!/^[0-9a-z$_]+$/.test(name)) {
      toast.critical("Database name may only contain lowercase letters, numbers, $ and _");
      return;
    }
    if (["test", "postgres", "template0", "template1", "information_schema"].includes(name.toLowerCase())) {
      toast.critical(`"${name}" is a reserved database name`);
      return;
    }
    setCreatingDb(true);
    try {
      const work = apiClient.post(`${base}/postgresql-dbs`, { name });
      toast.promise(work, {
        loading: "Creating database…",
        success: `Database "${name}" created`,
        error: (e: any) => e?.message || "Failed to create database",
      });
      await work;
      setNewDbName("");
      setDbDialogOpen(false);
      await loadAll({ silent: true });
    } catch {
      // error already toasted by promise helper
    } finally {
      setCreatingDb(false);
    }
  };

  const handleDeleteDb = async (dbName: string) => {
    if (!window.confirm(`Delete database "${dbName}"? This cannot be undone.`)) return;
    setDbActionLoading(`db-${dbName}`);
    try {
      const work = apiClient.delete(`${base}/postgresql-dbs/${encodeURIComponent(dbName)}`);
      toast.promise(work, {
        loading: `Deleting database "${dbName}"…`,
        success: `Database "${dbName}" deleted`,
        error: (e: any) => e?.message || "Failed to delete database",
      });
      await work;
      await loadAll({ silent: true });
    } catch {
      // error already toasted by promise helper
    } finally {
      setDbActionLoading(null);
    }
  };

  const handleCreateUser = async () => {
    const username = newUsername.trim();
    if (!username) {
      toast.error("Username is required");
      return;
    }
    if (!newPassword) {
      toast.error("Password is required");
      return;
    }
    setCreatingUser(true);
    try {
      const work = apiClient.post(`${base}/postgresql-users`, { username, password: newPassword });
      toast.promise(work, {
        loading: "Creating database user…",
        success: `User "${username}" created`,
        error: (e: any) => e?.message || "Failed to create user",
      });
      await work;
      setNewUsername("");
      setNewPassword("");
      setUserDialogOpen(false);
      await loadAll({ silent: true });
    } catch {
      // error already toasted by promise helper
    } finally {
      setCreatingUser(false);
    }
  };

  const handleDeleteUser = async (username: string) => {
    if (!window.confirm(`Delete user "${username}"? This cannot be undone.`)) return;
    setUserActionLoading(`user-${username}`);
    try {
      const work = apiClient.delete(`${base}/postgresql-users/${encodeURIComponent(username)}`);
      toast.promise(work, {
        loading: `Deleting user "${username}"…`,
        success: `User "${username}" deleted`,
        error: (e: any) => e?.message || "Failed to delete user",
      });
      await work;
      await loadAll({ silent: true });
    } catch {
      // error already toasted by promise helper
    } finally {
      setUserActionLoading(null);
    }
  };

  const openEditUser = (user: PostgresqlUser) => {
    setEditUsername(user.username);
    setEditPassword("");
    setEditUserOpen(true);
  };

  const handleSaveUser = async () => {
    if (!editPassword) {
      toast.error("Password is required");
      return;
    }
    setSavingUser(true);
    try {
      const work = apiClient.patch(`${base}/postgresql-users/${encodeURIComponent(editUsername)}`, {
        password: editPassword,
      });
      toast.promise(work, {
        loading: "Updating password…",
        success: `Password updated for "${editUsername}"`,
        error: (e: any) => e?.message || "Failed to update user",
      });
      await work;
      setEditPassword("");
      setEditUserOpen(false);
    } catch {
      // error already toasted by promise helper
    } finally {
      setSavingUser(false);
    }
  };

  const openAccess = (user: PostgresqlUser) => {
    setAccessUser(user);
    setAccessSelection(new Set(user.privs));
    setAccessOpen(true);
  };

  const toggleDb = (dbName: string) => {
    setAccessSelection((prev) => {
      const next = new Set(prev);
      if (next.has(dbName)) {
        next.delete(dbName);
      } else {
        next.add(dbName);
      }
      return next;
    });
  };

  const handleSaveAccess = async () => {
    if (!accessUser) return;
    setAccessLoading(true);
    const desired = new Set(accessSelection);
    const current = new Set(accessUser.privs);
    const toGrant = databases.map((d) => d.name).filter((n) => desired.has(n) && !current.has(n));
    const toRevoke = databases.map((d) => d.name).filter((n) => !desired.has(n) && current.has(n));
    const failed: string[] = [];

    // Apply grants then revokes; record per-db failures instead of aborting on the
    // first error so a partial failure still applies the rest. We always reload after,
    // so the UI reflects Enhance's actual state rather than a phantom selection.
    try {
      for (const name of toGrant) {
        try {
          await apiClient.post(`${base}/postgresql-users/${encodeURIComponent(accessUser.username)}/privileges`, {
            dbName: name,
          });
        } catch {
          failed.push(name);
        }
      }
      for (const name of toRevoke) {
        try {
          await apiClient.delete(`${base}/postgresql-users/${encodeURIComponent(accessUser.username)}/privileges/${encodeURIComponent(name)}`);
        } catch {
          failed.push(name);
        }
      }
    } finally {
      await loadAll({ silent: true });
      setAccessLoading(false);
    }

    if (failed.length === 0) {
      toast.short(`Access updated for "${accessUser.username}"`);
      setAccessOpen(false);
    } else {
      toast.critical(`Failed to update access for: ${failed.join(", ")}`);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
        <span className="ml-2 text-sm text-muted-foreground">Loading PostgreSQL data...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-md border border-destructive/50 bg-destructive/10 p-4 flex items-start justify-between gap-3">
        <div>
          <p className="font-medium text-destructive">Failed to load PostgreSQL data</p>
          <p className="text-xs text-muted-foreground mt-1">{error}</p>
        </div>
        <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing}>
          <RefreshCw className={`w-4 h-4 mr-1 ${refreshing ? "animate-spin" : ""}`} />
          Retry
        </Button>
      </div>
    );
  }

  const usageLabel = formatDatabaseUsage(limit);
  const limitReached = isDatabaseLimitReached(limit);

  return (
    <div className="space-y-6">
      <DatabaseConnectionInfo kind="postgresql" tcpIp={tcpIp ?? null} unixUser={unixUser ?? null} />

      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold flex items-center gap-2">
            <Database className="w-5 h-5" />
            PostgreSQL Databases
            {usageLabel && (
              <span className={`text-sm font-normal ${limitReached ? "text-destructive" : "text-muted-foreground"}`}>
                ({usageLabel})
              </span>
            )}
          </h3>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">Manage PostgreSQL databases.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw className={`w-4 h-4 mr-1 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={() => setDbDialogOpen(true)} disabled={limitReached} title={limitReached ? "Plan database limit reached" : undefined}>
            <Plus className="w-4 h-4 mr-1" />
            Add Database
          </Button>
        </div>
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Size</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {databases.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="text-center text-muted-foreground py-8">
                  No PostgreSQL databases yet.
                </TableCell>
              </TableRow>
            ) : (
              databases.map((db) => (
                <TableRow key={db.name}>
                  <TableCell className="font-mono">{db.name}</TableCell>
                  <TableCell>{formatDatabaseSize(db.size)}</TableCell>
                  <TableCell>{formatDate(db.createdAt)}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDeleteDb(db.name)}
                      disabled={dbActionLoading === `db-${db.name}`}
                    >
                      {dbActionLoading === `db-${db.name}` ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4 text-destructive" />
                      )}
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold flex items-center gap-2">
            <UserCircle className="w-5 h-5" />
            PostgreSQL Users
          </h3>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            Manage PostgreSQL users. Granting access gives the user admin privileges on a database.
          </p>
        </div>
        <Button size="sm" onClick={() => setUserDialogOpen(true)}>
          <Plus className="w-4 h-4 mr-1" />
          Add User
        </Button>
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Username</TableHead>
              <TableHead>Database Access</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="text-center text-muted-foreground py-8">
                  No PostgreSQL users yet.
                </TableCell>
              </TableRow>
            ) : (
              users.map((user) => (
                <TableRow key={user.username}>
                  <TableCell className="font-mono">{user.username}</TableCell>
                  <TableCell>
                    {user.privs.length === 0 ? (
                      <span className="text-xs text-muted-foreground">No access</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {user.privs.map((db) => (
                          <Badge key={db} variant="secondary" className="font-mono text-xs">
                            {db}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>{formatDate(user.createdAt)}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openAccess(user)}
                        title="Manage database access"
                      >
                        <KeyRound className="w-4 h-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openEditUser(user)}
                        title="Change password"
                      >
                        <Pencil className="w-4 h-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteUser(user.username)}
                        disabled={userActionLoading === `user-${user.username}`}
                      >
                        {userActionLoading === `user-${user.username}` ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4 text-destructive" />
                        )}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Create database dialog */}
      <Dialog open={dbDialogOpen} onOpenChange={setDbDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create PostgreSQL Database</DialogTitle>
            <DialogDescription>Add a new PostgreSQL database.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="pg-db-name">Database name</Label>
            <Input
              id="pg-db-name"
              value={newDbName}
              onChange={(e) => setNewDbName(e.target.value)}
              placeholder="e.g. mydb"
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDbDialogOpen(false)} disabled={creatingDb}>
              Cancel
            </Button>
            <Button onClick={handleCreateDb} disabled={creatingDb}>
              {creatingDb ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create user dialog */}
      <Dialog open={userDialogOpen} onOpenChange={setUserDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create PostgreSQL User</DialogTitle>
            <DialogDescription>Add a new PostgreSQL user.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="pg-user-name">Username</Label>
            <Input
              id="pg-user-name"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="e.g. db_admin"
              autoFocus
            />
            <Label htmlFor="pg-user-pass">Password</Label>
            <div className="flex items-center gap-2">
              <Input
                id="pg-user-pass"
                type="text"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="font-mono"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                title="Generate password"
                onClick={() => setNewPassword(generatePasswordWithSpecial(16))}
              >
                <Wand2 className="w-4 h-4" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                title="Copy password"
                disabled={!newPassword}
                onClick={() => handleCopyPassword(newPassword, "new")}
              >
                {copiedField === "new" ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Must contain a lowercase letter, an uppercase letter, a number, a special character, and be at least 10 characters.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUserDialogOpen(false)} disabled={creatingUser}>
              Cancel
            </Button>
            <Button onClick={handleCreateUser} disabled={creatingUser}>
              {creatingUser ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit user password dialog */}
      <Dialog open={editUserOpen} onOpenChange={setEditUserOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change Password — {editUsername}</DialogTitle>
            <DialogDescription>Set a new password for this PostgreSQL user.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="pg-edit-pass">New password</Label>
            <div className="flex items-center gap-2">
              <Input
                id="pg-edit-pass"
                type="text"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                className="font-mono"
                autoFocus
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                title="Generate password"
                onClick={() => setEditPassword(generatePasswordWithSpecial(16))}
              >
                <Wand2 className="w-4 h-4" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                title="Copy password"
                disabled={!editPassword}
                onClick={() => handleCopyPassword(editPassword, "edit")}
              >
                {copiedField === "edit" ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Must contain a lowercase letter, an uppercase letter, a number, a special character, and be at least 10 characters.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditUserOpen(false)} disabled={savingUser}>
              Cancel
            </Button>
            <Button onClick={handleSaveUser} disabled={savingUser}>
              {savingUser ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manage access dialog */}
      <Dialog open={accessOpen} onOpenChange={setAccessOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Manage Database Access — {accessUser?.username}</DialogTitle>
            <DialogDescription>
              Pick the privileges for <span className="font-medium text-foreground">{accessUser?.username}</span> on each database. PostgreSQL grants full admin on the chosen database. "None" delinks the user from that database.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2 max-h-80 overflow-y-auto">
            {databases.length === 0 ? (
              <p className="text-sm text-muted-foreground">No databases available.</p>
            ) : (
              databases.map((db) => (
                <div key={db.name} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                  <span className="font-mono text-sm truncate">{db.name}</span>
                  <Select
                    value={accessSelection.has(db.name) ? "admin" : "none"}
                    onValueChange={(value) => {
                      if (value === "admin" && !accessSelection.has(db.name)) toggleDb(db.name);
                      if (value === "none" && accessSelection.has(db.name)) toggleDb(db.name);
                    }}
                  >
                    <SelectTrigger className="w-40">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="admin">Admin</SelectItem>
                      <SelectItem value="none">None</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              ))
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAccessOpen(false)} disabled={accessLoading}>
              Cancel
            </Button>
            <Button onClick={handleSaveAccess} disabled={accessLoading || databases.length === 0}>
              {accessLoading ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}
              Save Access
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
