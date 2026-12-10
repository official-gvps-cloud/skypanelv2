import { useCallback, useEffect, useState } from "react";
import {
  Loader2,
  Plus,
  Trash2,
  Pencil,
  Users,
  AlertTriangle,
} from "lucide-react";
import { IconStack } from "@/components/shared/icon-stack";
import { toast } from "@/lib/toast";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";

interface FtpUser {
  account: string;
  homeDir: string;
}

interface FtpTabProps {
  subscriptionId: string;
}

function normalizeFtpAccount(value: string) {
  const trimmed = value.trim();
  const atIndex = trimmed.indexOf("@");
  return atIndex >= 0 ? trimmed.slice(0, atIndex).trim() : trimmed;
}

function normalizeFtpHomeDir(value: string) {
  return value.trim().replace(/\\/g, "/").replace(/^\/+/, "");
}

export default function FtpTab({ subscriptionId }: FtpTabProps) {
  const [users, setUsers] = useState<FtpUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    account: "",
    password: "",
    homeDir: "",
    createHome: true,
  });
  const [creating, setCreating] = useState(false);

  const [editUser, setEditUser] = useState<FtpUser | null>(null);
  const [editForm, setEditForm] = useState({
    password: "",
    homeDir: "",
  });
  const [editing, setEditing] = useState(false);

  const [deletingUser, setDeletingUser] = useState<string | null>(null);

  const fetchUsers = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await apiClient.get<{ users?: FtpUser[] }>(
        `/hosting/ftp/${subscriptionId}/ftp-users`
      );
      setUsers(data.users || []);
    } catch (err: any) {
      setError(err?.message || "Failed to load FTP users");
    } finally {
      setLoading(false);
    }
  }, [subscriptionId]);

  useEffect(() => {
    if (!subscriptionId) return;
    fetchUsers();
  }, [subscriptionId, fetchUsers]);

  const handleCreate = async () => {
    const account = normalizeFtpAccount(createForm.account);
    const homeDir = normalizeFtpHomeDir(createForm.homeDir);

    if (!account) {
      toast.error("Account is required");
      return;
    }
    if (!createForm.password.trim()) {
      toast.error("Password is required");
      return;
    }
    setCreating(true);
    try {
      const work = apiClient.post(`/hosting/ftp/${subscriptionId}/ftp-users?createHome=${createForm.createHome ? "true" : "false"}`, {
        account,
        password: createForm.password,
        homeDir,
      });
      toast.promise(work, {
        loading: "Creating FTP user…",
        success: "FTP user created",
        error: (e: any) => e?.message || "Failed to create FTP user",
      });
      await work;
      setCreateForm({ account: "", password: "", homeDir: "", createHome: true });
      setIsCreateOpen(false);
      await fetchUsers();
    } catch {
      // error already toasted by promise helper
    } finally {
      setCreating(false);
    }
  };

  const openEdit = (user: FtpUser) => {
    setEditUser(user);
    setEditForm({ password: "", homeDir: user.homeDir || "" });
  };

  const handleEdit = async () => {
    if (!editUser) return;
    const homeDir = normalizeFtpHomeDir(editForm.homeDir);
    try {
      setEditing(true);
      await apiClient.patch(
        `/hosting/ftp/${subscriptionId}/ftp-users/${encodeURIComponent(editUser.account)}`,
        {
          password: editForm.password || undefined,
          homeDir,
        }
      );
      toast.short("FTP user updated");
      setEditUser(null);
      await fetchUsers();
    } catch (err: any) {
      toast.errorDescribed("Failed to update FTP user", err?.message || "Unknown error");
    } finally {
      setEditing(false);
    }
  };

  const handleDelete = async (username: string) => {
    const deleteHome = confirm("Delete this user's home directory too? This is only allowed when it is inside the website home.");
    setDeletingUser(username);
    try {
      const work = apiClient.delete(
        `/hosting/ftp/${subscriptionId}/ftp-users/${encodeURIComponent(username)}?deleteHome=${deleteHome ? "true" : "false"}`,
      );
      toast.promise(work, {
        loading: "Deleting FTP user…",
        success: "FTP user deleted",
        error: (e: any) => e?.message || "Failed to delete FTP user",
      });
      await work;
      await fetchUsers();
    } catch {
      // error already toasted by promise helper
    } finally {
      setDeletingUser(null);
    }
  };

  return (
    <div className="space-y-6">
      <TerminalPanel title="FTP Users" prompt="$">
        <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
            <Users className="h-3.5 w-3.5 text-primary" />
            Manage FTP users and their home directories.
          </p>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={() => setIsCreateOpen(true)}
              disabled={loading}
            >
              <Plus className="h-4 w-4 mr-1.5" />
              Create User
            </Button>
          </div>
        </div>
        <div className="p-4 sm:p-5">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : error ? (
            <div className="flex items-center gap-2 rounded-lg border border-border border-l-2 border-l-[var(--warning)] bg-card px-4 py-3 text-sm text-foreground">
              <AlertTriangle className="h-4 w-4 text-[var(--warning)]" />
              {error}
            </div>
          ) : users.length === 0 ? (
            <div className="py-8 text-center">
              <IconStack aria-hidden="true" className="mx-auto mb-3 h-24 w-22 text-primary">
                <Users className="size-5 text-primary" />
              </IconStack>
              <p className="text-sm text-muted-foreground">No FTP users found.</p>
            </div>
          ) : (
            <div className="overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Account</TableHead>
                    <TableHead>Home Directory</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((user) => (
                    <TableRow key={user.account}>
                      <TableCell className="font-medium">
                        {user.account}
                      </TableCell>
                      <TableCell>
                        {user.homeDir || (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openEdit(user)}
                          >
                            <Pencil className="h-3.5 w-3.5 mr-1" />
                            Edit
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => handleDelete(user.account)}
                            disabled={deletingUser === user.account}
                          >
                            {deletingUser === user.account ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5 mr-1" />
                            )}
                            Delete
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </TerminalPanel>

      {/* Create Dialog */}
      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create FTP User</DialogTitle>
            <DialogDescription>
              Add a new FTP user to this hosting subscription.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label htmlFor="ftp-account" className="text-sm font-medium">Account</label>
              <Input
                id="ftp-account"
                value={createForm.account}
                onChange={(e) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    account: e.target.value,
                  }))
                }
                placeholder="ftpuser"
              />
              <p className="text-xs text-muted-foreground">
                Enter only the username. Enhance appends the website primary domain automatically.
              </p>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="ftp-password" className="text-sm font-medium">Password</label>
              <Input
                id="ftp-password"
                type="password"
                value={createForm.password}
                onChange={(e) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    password: e.target.value,
                  }))
                }
                placeholder="••••••••"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="ftp-home-dir" className="text-sm font-medium">Home Directory</label>
              <Input
                id="ftp-home-dir"
                value={createForm.homeDir}
                onChange={(e) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    homeDir: normalizeFtpHomeDir(e.target.value),
                  }))
                }
                placeholder="public_html"
              />
              <p className="text-xs text-muted-foreground">
                Use a relative path. Leave blank to use the website base directory.
              </p>
            </div>
            <div className="flex items-start gap-2 rounded-lg border p-3">
              <Checkbox
                id="ftp-create-home"
                checked={createForm.createHome}
                onCheckedChange={(checked) =>
                  setCreateForm((prev) => ({ ...prev, createHome: checked === true }))
                }
              />
              <div className="space-y-1">
                <label htmlFor="ftp-create-home" className="text-sm font-medium">Create home directory if missing</label>
                <p className="text-xs text-muted-foreground">
                  Enhance will try to create the requested home directory during user creation.
                </p>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsCreateOpen(false)}
              disabled={creating}
            >
              Cancel
            </Button>
            <Button onClick={handleCreate} disabled={creating}>
              {creating && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog
        open={!!editUser}
        onOpenChange={(open) => {
          if (!open) setEditUser(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit FTP User</DialogTitle>
            <DialogDescription>
              Update password or home directory for{" "}
              <span className="font-medium">{editUser?.account}</span>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label htmlFor="ftp-edit-password" className="text-sm font-medium">New Password</label>
              <Input
                id="ftp-edit-password"
                type="password"
                value={editForm.password}
                onChange={(e) =>
                  setEditForm((prev) => ({
                    ...prev,
                    password: e.target.value,
                  }))
                }
                placeholder="Leave blank to keep current"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="ftp-edit-home-dir" className="text-sm font-medium">Home Directory</label>
              <Input
                id="ftp-edit-home-dir"
                value={editForm.homeDir}
                onChange={(e) =>
                  setEditForm((prev) => ({
                    ...prev,
                    homeDir: normalizeFtpHomeDir(e.target.value),
                  }))
                }
                placeholder="public_html"
              />
              <p className="text-xs text-muted-foreground">
                Use a relative path. Leave blank to use the website base directory.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setEditUser(null)}
              disabled={editing}
            >
              Cancel
            </Button>
            <Button onClick={handleEdit} disabled={editing}>
              {editing && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
