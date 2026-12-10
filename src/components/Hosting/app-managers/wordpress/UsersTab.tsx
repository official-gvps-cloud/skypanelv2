import { useState } from "react";
import {
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Users as UsersIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import type { WordPressUser } from "./types";
import type { WordPressToolkit } from "./useWordPressToolkit";

/**
 * WordPress users table + create/edit dialogs + SSO launch. Behavior is
 * unchanged from the former single-file manager — only restyled.
 */
export function UsersTab({ toolkit }: { toolkit: WordPressToolkit }) {
  const { users, loading, actionLoading, creatingUser, updatingUser } = toolkit;

  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const [editDialog, setEditDialog] = useState<{ user: WordPressUser } | null>(null);
  const [editEmail, setEditEmail] = useState("");
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editPassword, setEditPassword] = useState("");

  const openEdit = (user: WordPressUser) => {
    setEditDialog({ user });
    setEditEmail(user.email);
    setEditDisplayName(user.displayName?.trim() || user.username);
    setEditPassword("");
  };

  const closeEdit = () => {
    setEditDialog(null);
    setEditPassword("");
  };

  const handleCreate = async () => {
    if (!newUsername.trim() || !newEmail.trim() || !newPassword.trim()) {
      return; // inline validation below keeps the button disabled until complete
    }
    const success = await toolkit.createUser({
      login: newUsername.trim(),
      name: newUsername.trim(),
      email: newEmail.trim(),
      password: newPassword,
    });
    if (success) {
      setCreateOpen(false);
      setNewUsername("");
      setNewEmail("");
      setNewPassword("");
    }
  };

  const handleSaveEdit = async () => {
    if (!editDialog) return;
    const payload: { email?: string; name?: string; password?: string } = {};
    if (editEmail.trim()) payload.email = editEmail.trim();
    if (editDisplayName.trim()) payload.name = editDisplayName.trim();
    if (editPassword.trim()) payload.password = editPassword.trim();
    if (Object.keys(payload).length === 0) return; // Save disabled until a field changes
    const success = await toolkit.updateUser(editDialog.user.id, payload);
    if (success) closeEdit();
  };

  const createIncomplete = !newUsername.trim() || !newEmail.trim() || !newPassword.trim();
  const editUnchanged =
    !editDialog ||
    (editEmail.trim() === (editDialog.user.email ?? "") &&
      editDisplayName.trim() === (editDialog.user.displayName?.trim() || editDialog.user.username) &&
      !editPassword.trim());

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {users.length} {users.length === 1 ? "user" : "users"} with access to this WordPress site
        </p>
        <Button variant="outline" size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-3 w-3 mr-1.5" />Add User
        </Button>
      </div>

      {loading && users.length === 0 ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} className="h-12 w-full rounded-lg" />
          ))}
        </div>
      ) : users.length === 0 ? (
        !loading && (
          <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-10 ring-1 ring-foreground/10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <UsersIcon className="h-8 w-8" />
              </EmptyMedia>
              <EmptyTitle>No WordPress users</EmptyTitle>
              <EmptyDescription>
                Add the first user account for this WordPress installation.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )
      ) : (
        <div className="rounded-lg border ring-1 ring-foreground/5 border-l-2 border-l-primary/40">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Username</TableHead>
                <TableHead>Email</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((user) => (
                <TableRow key={user.id}>
                  <TableCell className="font-medium">
                    <div>{user.username}</div>
                    {user.displayName && user.displayName !== user.username ? (
                      <div className="text-xs font-normal text-muted-foreground">{user.displayName}</div>
                    ) : null}
                  </TableCell>
                  <TableCell>{user.email}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button variant="ghost" size="sm" aria-label="Edit user" onClick={() => openEdit(user)} disabled={updatingUser}>
                        <Pencil className="h-3 w-3" />
                      </Button>
                      <Button variant="ghost" size="sm" aria-label="Open WordPress admin via SSO" onClick={() => void toolkit.openSso(user.id)}>
                        <ExternalLink className="h-3 w-3" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="Delete user"
                        onClick={() => void toolkit.deleteUser(user.id, user.username)}
                        disabled={actionLoading === `user-${user.id}`}
                        className="text-destructive hover:text-destructive"
                      >
                        {actionLoading === `user-${user.id}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Edit User Dialog */}
      <Dialog
        open={Boolean(editDialog)}
        onOpenChange={(open) => {
          if (!open) closeEdit();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit WordPress User</DialogTitle>
            <DialogDescription>
              Update the WordPress user fields exposed by Enhance: name, email, and password.
            </DialogDescription>
          </DialogHeader>
          {editDialog ? (
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="wp-edit-user-name">Name</Label>
                <Input
                  id="wp-edit-user-name"
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  autoComplete="off"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="wp-edit-user-email">Email</Label>
                <Input
                  id="wp-edit-user-email"
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  autoComplete="off"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="wp-edit-user-password">New password</Label>
                <Input
                  id="wp-edit-user-password"
                  type="password"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="Leave blank to keep current"
                  autoComplete="new-password"
                />
              </div>
              <div className="rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground">
                <div>
                  <div className="font-medium text-foreground">Login</div>
                  <div>{editDialog.user.username}</div>
                </div>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={closeEdit} disabled={updatingUser}>
              Cancel
            </Button>
            <Button size="sm" onClick={() => void handleSaveEdit()} disabled={updatingUser || editUnchanged}>
              {updatingUser && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create User Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create WordPress User</DialogTitle>
            <DialogDescription>Add a new user to this WordPress installation.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="wp-new-user-username">Username</Label>
              <Input id="wp-new-user-username" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} placeholder="admin" autoComplete="off" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="wp-new-user-email">Email</Label>
              <Input id="wp-new-user-email" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="user@example.com" autoComplete="off" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="wp-new-user-password">Password</Label>
              <Input id="wp-new-user-password" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="••••••••" autoComplete="new-password" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={() => void handleCreate()} disabled={creatingUser || createIncomplete}>
              {creatingUser && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
