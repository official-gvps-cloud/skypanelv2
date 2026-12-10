import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import {
  Loader2,
  RefreshCw,
  Trash2,
  Plus,
  Database,
  UserCircle,
  ExternalLink,
  Pencil,
  Globe,
  Wand2,
  Copy,
  Check,
  Upload,
  Download,
} from "lucide-react";
import { apiClient } from "@/lib/api";
import { cn } from "@/lib/utils";
import { IconStack } from "@/components/shared/icon-stack";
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
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  selectItems,
} from "@/components/ui/select";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";

interface MysqlDatabase {
  id?: string | null;
  name: string;
  size: number;
  createdAt?: string | null;
}

interface MysqlUser {
  username: string;
  dbId?: string | null;
  accessHosts: string[];
  grants: Record<string, string[]>;
  authPlugin?: string | null;
  createdAt?: string | null;
}

interface MysqlTabProps {
  subscriptionId: string;
  flavorLabel?: string;
  tcpIp?: string | null;
  unixUser?: string | null;
  limit?: DatabaseLimit | null;
}

// Enhance's MySQLUserGrants takes `grants: string[]` whose items are an enum the spec
// does not document but the API enforces at deserialization: lowercase camelCase variants
// (alter, alterRoutine, createTemporaryTables, lockTables, showView, …). Sending the
// uppercase SQL identifiers makes the PUT fail with `400 unknown variant "ALTER"`. The
// values below are the exact strings sent in the PUT and matched against the grants
// Enhance returns on GET (the wildcard "*" table-scope is implied by the API); labels
// mirror the Enhance UI. (The enum also has `all` and `createTablespace`, not exposed here.)
const MYSQL_PRIVILEGES = [
  { value: "alter", label: "Alter" },
  { value: "alterRoutine", label: "Alter routine" },
  { value: "create", label: "Create" },
  { value: "createRoutine", label: "Create routine" },
  { value: "createTemporaryTables", label: "Create temporary tables" },
  { value: "createView", label: "Create view" },
  { value: "delete", label: "Delete" },
  { value: "drop", label: "Drop" },
  { value: "event", label: "Event" },
  { value: "execute", label: "Execute" },
  { value: "index", label: "Index" },
  { value: "insert", label: "Insert" },
  { value: "lockTables", label: "Lock tables" },
  { value: "references", label: "References" },
  { value: "select", label: "Select" },
  { value: "showView", label: "Show view" },
  { value: "trigger", label: "Trigger" },
  { value: "update", label: "Update" },
] as const;

const ALL_PRIVILEGE_VALUES = MYSQL_PRIVILEGES.map((p) => p.value) as string[];

const MYSQL_AUTH_PLUGINS = [
  { value: "mysql_native_password", label: "mysql_native_password" },
  { value: "caching_sha2_password", label: "caching_sha2_password" },
] as const;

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

function getGrantLabels(grants: Record<string, string[]> | null | undefined): string[] {
  if (!grants || typeof grants !== "object") return [];
  // Enhance keys grants by TABLE name (the wildcard "*" means all tables), not by
  // database name. Flatten to a de-duplicated list of privileges for display.
  const all = Object.values(grants).flat();
  return Array.from(new Set(all.filter((p): p is string => typeof p === "string")));
}

export default function MysqlTab({ subscriptionId, flavorLabel = "MySQL", tcpIp, unixUser, limit }: MysqlTabProps) {
  const [databases, setDatabases] = useState<MysqlDatabase[]>([]);
  const [users, setUsers] = useState<MysqlUser[]>([]);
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
  const [newAuthPlugin, setNewAuthPlugin] = useState<string>("mysql_native_password");
  const [creatingUser, setCreatingUser] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [editUserOpen, setEditUserOpen] = useState(false);
  const [editUsername, setEditUsername] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [savingUser, setSavingUser] = useState(false);

  const [accessHostOpen, setAccessHostOpen] = useState(false);
  const [accessHostUsername, setAccessHostUsername] = useState("");
  const [newHost, setNewHost] = useState("");
  const [addingHost, setAddingHost] = useState(false);
  const [removingHost, setRemovingHost] = useState<string | null>(null);

  const [manageAccessOpen, setManageAccessOpen] = useState(false);
  const [accessUser, setAccessUser] = useState<MysqlUser | null>(null);
  // accessDbId is the Enhance DB UUID we send in the privileges PUT (the spec's
  // MySQLUserGrants.dbName is format: uuid). It is null until the operator picks a
  // database explicitly (we never silently default to databases[0]).
  const [accessDbId, setAccessDbId] = useState<string | null>(null);
  const [accessPrivileges, setAccessPrivileges] = useState<string[]>([]);
  const [managingAccess, setManagingAccess] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [importDbName, setImportDbName] = useState("");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importForce, setImportForce] = useState(false);
  const [importing, setImporting] = useState(false);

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

  const openImport = (dbName: string) => {
    setImportDbName(dbName);
    setImportFile(null);
    setImportForce(false);
    setImportOpen(true);
  };

  const handleRunImport = async () => {
    if (!subscriptionId || !importDbName) return;
    if (!importFile) {
      toast.error("Choose a .sql, .gz, or .zip file (≤500MB)");
      return;
    }
    if (importFile.size > 500 * 1024 * 1024) {
      toast.error("File exceeds the 500MB limit");
      return;
    }
    setImporting(true);
    try {
      const form = new FormData();
      form.append("sql", importFile, importFile.name);
      form.append("force", String(importForce));
      const work = apiClient.postFormData(
        `/hosting/mysql/${subscriptionId}/mysql-dbs/${encodeURIComponent(importDbName)}/sql`,
        form,
      );
      toast.promise(work, {
        loading: "Importing SQL…",
        success: "SQL import complete",
        error: (e: any) => e?.message || "Failed to import SQL",
      });
      await work;
      setImportOpen(false);
      await loadData();
    } catch {
      // error already toasted by promise helper
    } finally {
      setImporting(false);
    }
  };

  const handleExport = async (dbName: string) => {
    if (!subscriptionId) return;
    setDbActionLoading(`export-${dbName}`);
    try {
      const res = await apiClient.get<{ path?: string | null }>(
        `/hosting/mysql/${subscriptionId}/mysql-dbs/${encodeURIComponent(dbName)}/sql`,
      );
      if (res?.path) {
        toast.short(`Backup ready at: ${res.path}`);
      } else {
        toast.successDescribed("Backup queued", "check Enhance panel for the download");
      }
    } catch (err) {
      toast.errorDescribed("Failed to export SQL", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setDbActionLoading(null);
    }
  };

  const loadData = useCallback(async () => {
    if (!subscriptionId) return;
    setRefreshing(true);
    setError(null);
    try {
      const [dbsRes, usersRes] = await Promise.all([
        apiClient.get<{ databases?: MysqlDatabase[] }>(`/hosting/mysql/${subscriptionId}/mysql-dbs`),
        apiClient.get<{ users?: MysqlUser[] }>(`/hosting/mysql/${subscriptionId}/mysql-users`),
      ]);
      setDatabases(dbsRes.databases ?? []);
      setUsers(usersRes.users ?? []);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load MySQL data";
      setError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [subscriptionId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateDb = async () => {
    if (!subscriptionId) return;
    if (!newDbName.trim()) { toast.error("Database name is required"); return; }
    setCreatingDb(true);
    try {
      const work = apiClient.post(`/hosting/mysql/${subscriptionId}/mysql-dbs`, { name: newDbName.trim() });
      toast.promise(work, {
        loading: "Creating database…",
        success: "Database created",
        error: (e: any) => e?.message || "Failed to create database",
      });
      await work;
      setNewDbName("");
      setDbDialogOpen(false);
      await loadData();
    } catch {
      // error already toasted by promise helper
    } finally {
      setCreatingDb(false);
    }
  };

  const handleDeleteDb = async (dbName: string) => {
    if (!subscriptionId) return;
    if (!confirm(`Delete database "${dbName}"?`)) return;
    setDbActionLoading(dbName);
    try {
      const work = apiClient.delete(`/hosting/mysql/${subscriptionId}/mysql-dbs/${encodeURIComponent(dbName)}`);
      toast.promise(work, {
        loading: `Deleting database "${dbName}"…`,
        success: `Database "${dbName}" deleted`,
        error: (e: any) => e?.message || "Failed to delete database",
      });
      await work;
      await loadData();
    } catch {
      // error already toasted by promise helper
    } finally {
      setDbActionLoading(null);
    }
  };

  const handleDbSso = async (dbName: string) => {
    if (!subscriptionId) return;
    setDbActionLoading(dbName);
    try {
      const res = await apiClient.get<{ url?: string }>(
        `/hosting/mysql/${subscriptionId}/mysql-dbs/${encodeURIComponent(dbName)}/sso`,
      );
      if (res.url) {
        window.open(res.url, "_blank", "noopener,noreferrer");
      } else {
        toast.error("SSO URL not available");
      }
    } catch (err) {
      toast.errorDescribed("Failed to get SSO URL", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setDbActionLoading(null);
    }
  };

  const handleCreateUser = async () => {
    if (!subscriptionId) return;
    if (!newUsername.trim() || !newPassword.trim()) { toast.critical("Username and password are required"); return; }
    setCreatingUser(true);
    try {
      const work = apiClient.post(`/hosting/mysql/${subscriptionId}/mysql-users`, {
        username: newUsername.trim(),
        password: newPassword.trim(),
        authPlugin: newAuthPlugin,
      });
      toast.promise(work, {
        loading: "Creating database user…",
        success: "User created",
        error: (e: any) => e?.message || "Failed to create user",
      });
      await work;
      setNewUsername("");
      setNewPassword("");
      setUserDialogOpen(false);
      await loadData();
    } catch {
      // error already toasted by promise helper
    } finally {
      setCreatingUser(false);
    }
  };

  const handleDeleteUser = async (username: string) => {
    if (!subscriptionId) return;
    if (!confirm(`Delete user "${username}"?`)) return;
    setUserActionLoading(username);
    try {
      const work = apiClient.delete(`/hosting/mysql/${subscriptionId}/mysql-users/${encodeURIComponent(username)}`);
      toast.promise(work, {
        loading: `Deleting user "${username}"…`,
        success: `User "${username}" deleted`,
        error: (e: any) => e?.message || "Failed to delete user",
      });
      await work;
      await loadData();
    } catch {
      // error already toasted by promise helper
    } finally {
      setUserActionLoading(null);
    }
  };

  const handleEditUser = (user: MysqlUser) => {
    setEditUsername(user.username);
    setEditPassword("");
    setEditUserOpen(true);
  };

  const handleSaveUser = async () => {
    if (!subscriptionId || !editPassword) return;
    setSavingUser(true);
    try {
      const work = apiClient.put(`/hosting/mysql/${subscriptionId}/mysql-users/${encodeURIComponent(editUsername)}`, {
        password: editPassword,
      });
      toast.promise(work, {
        loading: "Updating password…",
        success: `Password updated for ${editUsername}`,
        error: (e: any) => e?.message || "Failed to update user",
      });
      await work;
      setEditUserOpen(false);
    } catch {
      // error already toasted by promise helper
    } finally {
      setSavingUser(false);
    }
  };

  const handleOpenAccessHosts = (user: MysqlUser) => {
    setAccessHostUsername(user.username);
    setNewHost("");
    setAccessHostOpen(true);
  };

  const handleAddHost = async () => {
    if (!subscriptionId || !newHost.trim()) return;
    setAddingHost(true);
    try {
      await apiClient.post(
        `/hosting/mysql/${subscriptionId}/mysql-users/${encodeURIComponent(accessHostUsername)}/access-hosts`,
        { accessHosts: [newHost.trim()] },
      );
      toast.short("Access host added");
      setNewHost("");
      await loadData();
    } catch (err) {
      toast.errorDescribed("Failed to add access host", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setAddingHost(false);
    }
  };

  const handleRemoveHost = async (host: string) => {
    if (!subscriptionId) return;
    setRemovingHost(host);
    try {
      await apiClient.delete(
        `/hosting/mysql/${subscriptionId}/mysql-users/${encodeURIComponent(accessHostUsername)}/access-hosts`,
        { accessHosts: [host] },
      );
      toast.short("Access host removed");
      await loadData();
    } catch (err) {
      toast.errorDescribed("Failed to remove access host", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setRemovingHost(null);
    }
  };

  // Enhance returns MySQLUser.grants keyed by TABLE name (the wildcard "*" grants for
  // all tables), NOT by database name. A user's effective privileges on a database are
  // the union of privileges across every table key, so we flatten for the editor.
  const grantsForDb = (user: MysqlUser): string[] => {
    if (!user?.grants || typeof user.grants !== "object") return [];
    const all = Object.values(user.grants).flat();
    return Array.from(new Set(all.filter((p): p is string => typeof p === "string")));
  };

  const openManageAccess = (user: MysqlUser) => {
    setAccessUser(user);
    // With a single DB, pre-select it. With multiple DBs, leave unselected so the
    // operator explicitly chooses which database this user is being linked to.
    if (databases.length === 1) {
      setAccessDbId(databases[0].id ?? (databases[0].name || null));
      setAccessPrivileges(grantsForDb(user));
    } else {
      setAccessDbId(null);
      setAccessPrivileges([]);
    }
    setManageAccessOpen(true);
  };

  const selectAccessDb = (dbId: string) => {
    setAccessDbId(dbId);
    setAccessPrivileges(accessUser ? grantsForDb(accessUser) : []);
  };

  const togglePrivilege = (value: string, checked: boolean) => {
    setAccessPrivileges((prev) =>
      checked ? Array.from(new Set([...prev, value])) : prev.filter((p) => p !== value),
    );
  };

  const allSelected = ALL_PRIVILEGE_VALUES.every((v) => accessPrivileges.includes(v));

  const toggleAllPrivileges = (checked: boolean) => {
    setAccessPrivileges(checked ? [...ALL_PRIVILEGE_VALUES] : []);
  };

  const handleManageAccess = async () => {
    if (!subscriptionId || !accessUser || !accessDbId) return;
    setManagingAccess(true);
    try {
      // PUT replaces this user's privileges on the db. The selected list grants exactly
      // those privileges; an empty array revokes all. dbName MUST be the database's UUID
      // (the spec's MySQLUserGrants.dbName is format: uuid) — sending the human-readable
      // name makes the call silently no-op or fail.
      await apiClient.put(
        `/hosting/mysql/${subscriptionId}/mysql-users/${encodeURIComponent(accessUser.username)}/privileges`,
        { dbName: accessDbId, grants: accessPrivileges },
      );
      toast.short("Privileges updated");
      setManageAccessOpen(false);
      await loadData();
    } catch (err) {
      toast.errorDescribed("Failed to update privileges", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setManagingAccess(false);
    }
  };

  if (loading && databases.length === 0 && users.length === 0) {
    return (
      <TerminalPanel title={`${flavorLabel} Databases`} prompt="$">
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          <span className="ml-2 text-sm text-muted-foreground">Loading {flavorLabel} data...</span>
        </div>
      </TerminalPanel>
    );
  }

  if (error) {
    return (
      <TerminalPanel title={`${flavorLabel} Databases`} prompt="$">
        <div className="px-6 py-8 text-center">
          <p className="text-sm text-muted-foreground mb-3">{error}</p>
          <Button variant="outline" size="sm" onClick={loadData}>
            <RefreshCw className="h-3 w-3 mr-1.5" />
            Retry
          </Button>
        </div>
      </TerminalPanel>
    );
  }

  const currentUser = users.find((u) => u.username === accessHostUsername);
  const selectedAccessDb = databases.find((d) => (d.id ?? d.name) === accessDbId) ?? null;
  const accessDbName = selectedAccessDb?.name ?? "";

  const usageLabel = formatDatabaseUsage(limit);
  const limitReached = isDatabaseLimitReached(limit);

  return (
    <div className="space-y-6">
      <DatabaseConnectionInfo kind="mysql" tcpIp={tcpIp ?? null} unixUser={unixUser ?? null} />

      {/* Databases */}
      <TerminalPanel title={`${flavorLabel} Databases`} prompt="$">
        <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
            <Database className="h-3.5 w-3.5 text-primary" />
            Manage {flavorLabel} databases.
            {usageLabel && (
              <span className={cn("ml-1", limitReached ? "text-destructive" : "text-muted-foreground/80")}>
                ({usageLabel})
              </span>
            )}
          </p>
          <div className="flex items-center gap-2">
              <Dialog open={dbDialogOpen} onOpenChange={setDbDialogOpen}>
                <DialogTrigger asChild>
                  <Button size="sm" disabled={limitReached} title={limitReached ? "Plan database limit reached" : undefined}>
                    <Plus className="h-4 w-4 mr-1" />New DB
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Create Database</DialogTitle>
                    <DialogDescription>Add a new {flavorLabel} database.</DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-2">
                    <div className="space-y-2">
                      <Label htmlFor="db-name">Database Name</Label>
                      <Input id="db-name" value={newDbName} onChange={(e) => setNewDbName(e.target.value)} placeholder="my_database" />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setDbDialogOpen(false)}>Cancel</Button>
                    <Button onClick={handleCreateDb} disabled={creatingDb}>
                      {creatingDb && <Loader2 className="h-4 w-4 animate-spin mr-1" />}Create
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
              <Button variant="outline" size="sm" onClick={loadData} disabled={refreshing}>
                <RefreshCw className={cn("h-3 w-3 mr-1.5", refreshing && "animate-spin")} />Refresh
              </Button>
          </div>
        </div>
        <div className="p-4 sm:p-5">
          {databases.length === 0 ? (
            <div className="text-center py-8">
              <IconStack aria-hidden="true" className="mx-auto mb-3 h-24 w-22 text-primary">
                <Database className="size-5 text-primary" />
              </IconStack>
              <p className="text-sm text-muted-foreground">No databases found.</p>
            </div>
          ) : (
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
                {databases.map((db) => (
                  <TableRow key={db.name}>
                    <TableCell className="font-medium">{db.name}</TableCell>
                    <TableCell>{formatDatabaseSize(db.size)}</TableCell>
                    <TableCell>{formatDate(db.createdAt)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button variant="outline" size="sm" onClick={() => handleDbSso(db.name)} disabled={dbActionLoading === db.name}>
                          {dbActionLoading === db.name ? <Loader2 className="h-3 w-3 animate-spin" /> : <ExternalLink className="h-3 w-3" />}
                          <span className="ml-1">SSO</span>
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => openImport(db.name)} title="Import SQL file">
                          <Upload className="h-3 w-3" /><span className="ml-1">Import</span>
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => handleExport(db.name)} disabled={dbActionLoading === `export-${db.name}`} title="Export SQL file">
                          {dbActionLoading === `export-${db.name}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
                          <span className="ml-1">Export</span>
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => handleDeleteDb(db.name)} disabled={dbActionLoading === db.name} className="text-destructive hover:text-destructive">
                          <Trash2 className="h-3 w-3" /><span className="ml-1">Delete</span>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </TerminalPanel>

      {/* Users */}
      <TerminalPanel title={`${flavorLabel} Users`} prompt="$">
        <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
            <UserCircle className="h-3.5 w-3.5 text-primary" />
            Manage {flavorLabel} users and privileges.
          </p>
          <div className="flex items-center gap-2">
            <Dialog open={userDialogOpen} onOpenChange={setUserDialogOpen}>
              <DialogTrigger asChild>
                <Button size="sm"><Plus className="h-4 w-4 mr-1" />New User</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Create {flavorLabel} User</DialogTitle>
                  <DialogDescription>Add a new {flavorLabel} user.</DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-2">
                  <div className="space-y-2">
                    <Label htmlFor="user-name">Username</Label>
                    <Input id="user-name" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} placeholder="db_user" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="user-password">Password</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        id="user-password"
                        type="text"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="font-mono"
                        placeholder="••••••••"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        title="Generate password"
                        onClick={() => setNewPassword(generatePasswordWithSpecial(16))}
                      >
                        <Wand2 className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        title="Copy password"
                        disabled={!newPassword}
                        onClick={() => handleCopyPassword(newPassword, "new")}
                      >
                        {copiedField === "new" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Must contain a lowercase letter, an uppercase letter, a number, a special character, and be at least 10 characters.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="user-auth">Authentication plugin</Label>
                    <Select
                      items={selectItems(MYSQL_AUTH_PLUGINS, (opt) => opt.value, (opt) => opt.label)}
                      value={newAuthPlugin}
                      onValueChange={setNewAuthPlugin}
                    >
                      <SelectTrigger id="user-auth">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MYSQL_AUTH_PLUGINS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setUserDialogOpen(false)}>Cancel</Button>
                  <Button onClick={handleCreateUser} disabled={creatingUser}>
                    {creatingUser && <Loader2 className="h-4 w-4 animate-spin mr-1" />}Create
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </div>
        <div className="p-4 sm:p-5">
          {users.length === 0 ? (
            <div className="text-center py-8">
              <IconStack aria-hidden="true" className="mx-auto mb-3 h-24 w-22 text-primary">
                <UserCircle className="size-5 text-primary" />
              </IconStack>
              <p className="text-sm text-muted-foreground">No users found.</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Username</TableHead>
                  <TableHead>Access Hosts</TableHead>
                  <TableHead>Grants</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => (
                  <TableRow key={user.username}>
                    <TableCell className="font-medium">{user.username}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {user.accessHosts?.length ? (
                          user.accessHosts.map((host) => (
                            <Badge key={host} variant="outline" className="text-xs">{host}</Badge>
                          ))
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {(() => {
                          const labels = getGrantLabels(user.grants);
                          return labels.length ? (
                            labels.map((grant) => (
                              <Badge key={grant} variant="outline" className="text-xs">{grant}</Badge>
                            ))
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          );
                        })()}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openManageAccess(user)}
                          title="Edit privileges"
                        >
                          <Database className="h-3 w-3" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => handleEditUser(user)} title="Change password">
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => handleOpenAccessHosts(user)} title="Access hosts">
                          <Globe className="h-3 w-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDeleteUser(user.username)}
                          disabled={userActionLoading === user.username}
                          className="text-destructive hover:text-destructive"
                          title="Delete user"
                        >
                          {userActionLoading === user.username ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </TerminalPanel>

      {/* Edit User Password Dialog */}
      <Dialog open={editUserOpen} onOpenChange={setEditUserOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Change Password</DialogTitle>
            <DialogDescription>Update password for {editUsername}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>New Password</Label>
              <div className="flex items-center gap-2">
                <Input
                  type="text"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  className="font-mono"
                  placeholder="••••••••"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  title="Generate password"
                  onClick={() => setEditPassword(generatePasswordWithSpecial(16))}
                >
                  <Wand2 className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  title="Copy password"
                  disabled={!editPassword}
                  onClick={() => handleCopyPassword(editPassword, "edit")}
                >
                  {copiedField === "edit" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Must contain a lowercase letter, an uppercase letter, a number, a special character, and be at least 10 characters.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setEditUserOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={handleSaveUser} disabled={savingUser || !editPassword}>
              {savingUser && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Access Hosts Dialog */}
      <Dialog open={accessHostOpen} onOpenChange={setAccessHostOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Access Hosts</DialogTitle>
            <DialogDescription>Manage allowed hosts for {accessHostUsername}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="flex flex-wrap gap-2">
              {currentUser?.accessHosts?.length ? (
                currentUser.accessHosts.map((host) => (
                  <div key={host} className="flex items-center gap-1 rounded-md border px-2 py-1 text-xs">
                    <span>{host}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-4 w-4 p-0 text-destructive hover:text-destructive"
                      aria-label={`Remove access host ${host}`}
                      onClick={() => handleRemoveHost(host)}
                      disabled={removingHost === host}
                    >
                      {removingHost === host ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                    </Button>
                  </div>
                ))
              ) : (
                <p className="text-xs text-muted-foreground">No access hosts configured.</p>
              )}
            </div>
            <div className="flex gap-2">
              <Input
                value={newHost}
                onChange={(e) => setNewHost(e.target.value)}
                placeholder="e.g. 192.168.1.0/24 or %"
                className="flex-1"
                onKeyDown={(e) => { if (e.key === "Enter") handleAddHost(); }}
              />
              <Button size="sm" onClick={handleAddHost} disabled={addingHost || !newHost.trim()}>
                {addingHost ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setAccessHostOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Privileges Dialog */}
      <Dialog open={manageAccessOpen} onOpenChange={setManageAccessOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit privileges</DialogTitle>
            <DialogDescription>
              {accessDbName ? (
                <>
                  This will change{" "}
                  <span className="font-medium text-foreground">{accessUser?.username}</span>{" "}
                  privileges on{" "}
                  <span className="font-medium text-foreground">{accessDbName}</span> database.
                </>
              ) : databases.length === 0 ? (
                "No databases available."
              ) : (
                <>Select a database to set {accessUser?.username}'s privileges on it.</>
              )}
            </DialogDescription>
          </DialogHeader>
          {databases.length === 0 ? (
            <p className="text-sm text-muted-foreground py-2">No databases available.</p>
          ) : (
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="access-db">Database</Label>
                <Select
                  items={selectItems(
                    databases,
                    (db) => db.id ?? db.name,
                    (db) => db.name,
                  )}
                  value={accessDbId ?? ""}
                  onValueChange={selectAccessDb}
                >
                  <SelectTrigger id="access-db">
                    <SelectValue placeholder="Select a database" />
                  </SelectTrigger>
                  <SelectContent>
                    {databases.map((db) => (
                      <SelectItem key={db.id ?? db.name} value={db.id ?? db.name}>
                        {db.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <label className="flex items-center gap-2 rounded-md border px-3 py-2 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={(e) => toggleAllPrivileges(e.target.checked)}
                />
                <span>All database privileges</span>
              </label>
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 max-h-72 overflow-y-auto px-1">
                {MYSQL_PRIVILEGES.map((priv) => (
                  <label key={priv.value} className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={accessPrivileges.includes(priv.value)}
                      onChange={(e) => togglePrivilege(priv.value, e.target.checked)}
                    />
                    <span>{priv.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setManageAccessOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={handleManageAccess} disabled={managingAccess || !accessDbId}>
              {managingAccess && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Import SQL Dialog */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Import SQL — {importDbName}</DialogTitle>
            <DialogDescription>
              Upload a <code className="font-mono">.sql</code>, <code className="font-mono">.gz</code>, or <code className="font-mono">.zip</code> file (≤500MB) and execute it against this database.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="sql-file">SQL file</Label>
              <Input
                id="sql-file"
                type="file"
                accept=".sql,.gz,.zip"
                onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
              />
              {importFile && (
                <p className="text-xs text-muted-foreground">
                  {importFile.name} — {(importFile.size / (1024 * 1024)).toFixed(2)} MB
                </p>
              )}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={importForce}
                onChange={(e) => setImportForce(e.target.checked)}
              />
              <span>Continue on error (<code className="font-mono">--force</code>)</span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setImportOpen(false)} disabled={importing}>Cancel</Button>
            <Button size="sm" onClick={handleRunImport} disabled={importing || !importFile}>
              {importing && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}Upload
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
