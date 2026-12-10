/**
 * Admin SSH Key Management Component
 * Allows admins to view and manage SSH keys across all organizations
 */
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { toast } from "@/lib/toast";
import {
  Key,
  RefreshCw,
  Trash2,
  Copy,
  Check,
  Plus,
  Building2,
  Calendar,
  AlertTriangle,
  MoreHorizontal,
  Pencil,
} from 'lucide-react';
import { IconStack } from '@/components/shared/icon-stack';
import { cn } from '@/lib/utils';
import { apiClient } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import type { ColumnDef, RowSelectionState } from '@tanstack/react-table';
import {
  DataTable,
  DataTableColumnHeader,
  createSelectColumn,
} from '@/components/data-table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  selectItems,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { validateSSHPublicKey } from '@/lib/validation';
import type { AdminSSHKey } from '@/types/organizations';

interface Organization {
  id: string;
  name: string;
}

const ITEMS_PER_PAGE_OPTIONS = [10, 25, 50, 100];
const EMPTY_SSH_KEYS: AdminSSHKey[] = [];

// Helper to format date
const formatDate = (dateString: string) => {
  const date = new Date(dateString);
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
};

// Helper to truncate fingerprint for display
const truncateFingerprint = (fingerprint: string) => {
  if (fingerprint.length <= 23) return fingerprint;
  return `${fingerprint.substring(0, 11)}...${fingerprint.substring(fingerprint.length - 11)}`;
};

// Helper to truncate public key
const truncatePublicKey = (publicKey: string) => {
  const parts = publicKey.trim().split(/\s+/);
  const keyType = parts[0] || '';
  const keyData = parts[1] || '';
  
  if (keyData.length <= 20) {
    return `${keyType} ${keyData}`;
  }
  
  return `${keyType} ${keyData.substring(0, 10)}...${keyData.substring(keyData.length - 10)}`;
};

// Copy button component
const CopyButton: React.FC<{ text: string; label: string }> = ({ text, label }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.short(`${label} copied to clipboard`);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Failed to copy to clipboard');
    }
  };

  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-6 w-6 p-0"
      onClick={handleCopy}
    >
      {copied ? (
        <Check className="h-3 w-3 text-green-500" />
      ) : (
        <Copy className="h-3 w-3" />
      )}
    </Button>
  );
};

export const SSHKeyManagement: React.FC = () => {
  const { user } = useAuth();
  const [sshKeys, setSSHKeys] = useState<AdminSSHKey[]>(EMPTY_SSH_KEYS);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [error, setError] = useState('');

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(25);
  const [totalItems, setTotalItems] = useState(0);
  const totalPages = Math.ceil(totalItems / itemsPerPage);

  // Modal states
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [selectedKey, setSelectedKey] = useState<AdminSSHKey | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isAdding, setIsAdding] = useState(false);

  // Row selection + bulk delete state
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [bulkDeleteDialogOpen, setBulkDeleteDialogOpen] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);

  // Rename dialog state
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<AdminSSHKey | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [isRenaming, setIsRenaming] = useState(false);

  // Add key form state
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyPublicKey, setNewKeyPublicKey] = useState('');
  const [newKeyOrganizationId, setNewKeyOrganizationId] = useState('');
  const [formErrors, setFormErrors] = useState<{ name?: string; publicKey?: string; organization?: string }>({});

  const fetchSSHKeys = useCallback(async () => {
    if (!user) return;

    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      params.set('page', currentPage.toString());
      params.set('limit', itemsPerPage.toString());
      if (searchTerm) {
        params.set('search', searchTerm);
      }

      const data = await apiClient.get<{
        keys: AdminSSHKey[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }>(`/admin/ssh-keys?${params.toString()}`);

      setSSHKeys(data.keys?.length ? data.keys : EMPTY_SSH_KEYS);
      setTotalItems(data.pagination?.total || 0);
    } catch (error: any) {
      const errorMessage = error.message || 'Failed to load SSH keys';
      setError(errorMessage);
      toast.errorDescribed("Operation failed", errorMessage || "Unknown error");
    } finally {
      setLoading(false);
    }
  }, [user, currentPage, itemsPerPage, searchTerm]);

  const fetchOrganizations = useCallback(async () => {
    if (!user) return;

    try {
      const data = await apiClient.get<{ organizations: Organization[] }>('/organizations/all');
      setOrganizations(data.organizations || []);
    } catch (error: any) {
      console.error('Failed to load organizations:', error);
    }
  }, [user]);

  useEffect(() => {
    fetchSSHKeys();
  }, [fetchSSHKeys]);

  useEffect(() => {
    if (addDialogOpen) {
      fetchOrganizations();
    }
  }, [addDialogOpen, fetchOrganizations]);

  // Reset to first page when search changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm]);

  const selectedIds = useMemo(
    () => Object.keys(rowSelection).filter((id) => rowSelection[id]),
    [rowSelection],
  );

  const handleDeleteClick = (key: AdminSSHKey) => {
    setSelectedKey(key);
    setDeleteDialogOpen(true);
  };

  const handleDeleteKey = async () => {
    if (!selectedKey) return;

    setIsDeleting(true);
    try {
      const work = apiClient.delete(`/admin/ssh-keys/${selectedKey.id}`);
      toast.promise(work, {
        loading: "Deleting SSH key…",
        success: "SSH key deleted",
        error: (e: any) => e?.message || "Failed to delete SSH key",
      });
      await work;
      setDeleteDialogOpen(false);
      setSelectedKey(null);
      fetchSSHKeys();
    } catch {
      // toast.promise already surfaced
    } finally {
      setIsDeleting(false);
    }
  };

  const handleBulkDeleteConfirm = async () => {
    if (selectedIds.length === 0) return;
    setIsBulkDeleting(true);
    const keyIds = [...selectedIds];
    try {
      const work = (async () => {
        const result = await apiClient.post<{
          deleted: { id: string; name: string }[];
          skipped: { id: string; name: string; reason: string }[];
        }>('/admin/ssh-keys/bulk-delete', { keyIds });
        setRowSelection({});
        await fetchSSHKeys();
        return result;
      })();
      toast.promise(work, {
        loading: `Deleting ${keyIds.length} SSH key${keyIds.length !== 1 ? 's' : ''}…`,
        success: (result) => {
          setBulkDeleteDialogOpen(false);
          const { deleted, skipped } = result;
          return skipped.length > 0
            ? `Deleted ${deleted.length}, skipped ${skipped.length}`
            : `Deleted ${deleted.length} SSH key${deleted.length !== 1 ? 's' : ''}`;
        },
        error: (e: any) => e?.message || 'Failed to bulk delete SSH keys',
      });
      await work;
    } catch {
      // toast.promise already surfaced
    } finally {
      setIsBulkDeleting(false);
    }
  };

  // Rename handlers
  const handleRenameClick = (key: AdminSSHKey) => {
    setRenameTarget(key);
    setRenameValue(key.name);
    setRenameDialogOpen(true);
  };

  const handleRenameConfirm = async () => {
    if (!renameTarget) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      toast.error('Name is required');
      return;
    }

    setIsRenaming(true);
    try {
      const work = apiClient.patch(`/admin/ssh-keys/${renameTarget.id}`, { name: trimmed });
      toast.promise(work, {
        loading: 'Renaming SSH key…',
        success: 'SSH key renamed',
        error: (e: any) => e?.message || 'Failed to rename SSH key',
      });
      await work;
      setRenameDialogOpen(false);
      setRenameTarget(null);
      fetchSSHKeys();
    } catch {
      // toast.promise already surfaced
    } finally {
      setIsRenaming(false);
    }
  };

  const validateAddForm = (): boolean => {
    const errors: { name?: string; publicKey?: string; organization?: string } = {};

    if (!newKeyName.trim()) {
      errors.name = 'Name is required';
    } else if (newKeyName.length > 100) {
      errors.name = 'Name must be less than 100 characters';
    }

    if (!newKeyOrganizationId) {
      errors.organization = 'Organization is required';
    }

    const keyValidation = validateSSHPublicKey(newKeyPublicKey);
    if (!keyValidation.valid) {
      errors.publicKey = keyValidation.error;
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleAddKey = async () => {
    if (!validateAddForm()) return;

    setIsAdding(true);
    try {
      const work = apiClient.post('/admin/ssh-keys', {
        organizationId: newKeyOrganizationId,
        name: newKeyName.trim(),
        publicKey: newKeyPublicKey.trim(),
      });
      toast.promise(work, {
        loading: "Saving SSH key…",
        success: "SSH key added",
        error: (e: any) => e?.message || "Failed to add SSH key",
      });
      await work;
      setAddDialogOpen(false);
      setNewKeyName('');
      setNewKeyPublicKey('');
      setNewKeyOrganizationId('');
      setFormErrors({});
      fetchSSHKeys();
    } catch {
      // toast.promise already surfaced
    } finally {
      setIsAdding(false);
    }
  };

  const handleRefresh = () => {
    fetchSSHKeys();
  };

  // Column definitions for the DataGrid. Selection + handlers are referenced
  // from this component so the checkboxes and bulk actions keep working
  // exactly as before (selection is a manual Set, not tanstack rowSelection).
  const columns = useMemo<ColumnDef<AdminSSHKey>[]>(
    () => [
      createSelectColumn<AdminSSHKey>(),
      {
        accessorKey: 'name',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Name / Organization" />,
        cell: ({ row }) => {
          const key = row.original;
          return (
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Key className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="max-w-[220px] truncate font-medium" title={key.name}>
                  {key.name}
                </p>
                <p
                  className="flex max-w-[220px] items-center gap-1 text-xs text-muted-foreground"
                  title={key.organization_name}
                >
                  <Building2 className="h-3 w-3 shrink-0" />
                  <span className="truncate">{key.organization_name}</span>
                </p>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'fingerprint',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Key Material" />,
        cell: ({ row }) => {
          const key = row.original;
          return (
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex items-center gap-1.5">
                <code
                  className="max-w-[220px] truncate rounded bg-muted px-2 py-0.5 font-mono text-xs"
                  title={key.fingerprint}
                >
                  {truncateFingerprint(key.fingerprint)}
                </code>
                <CopyButton text={key.fingerprint} label="Fingerprint" />
              </div>
              <div className="flex items-center gap-1.5">
                <code
                  className="max-w-[220px] truncate rounded bg-muted px-2 py-0.5 font-mono text-xs"
                  title={key.public_key}
                >
                  {truncatePublicKey(key.public_key)}
                </code>
                <CopyButton text={key.public_key} label="Public key" />
              </div>
            </div>
          );
        },
      },
      {
        id: 'status',
        accessorFn: (row) => (row.linode_key_id ? 'synced' : 'local'),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) =>
          row.original.linode_key_id ? (
            <Badge variant="outline" className="border-green-400/30 bg-green-400/10 text-green-600 dark:text-green-400">
              <Check className="mr-1 h-3 w-3" />
              Synced
            </Badge>
          ) : (
            <Badge variant="outline" className="border-yellow-400/30 bg-yellow-400/10 text-yellow-600 dark:text-yellow-400">
              <AlertTriangle className="mr-1 h-3 w-3" />
              Local Only
            </Badge>
          ),
      },
      {
        accessorKey: 'created_at',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Created" />,
        cell: ({ row }) => {
          const key = row.original;
          const creator = key.creator?.name || key.creator?.email;
          return (
            <div className="min-w-0">
              <p className="max-w-[180px] truncate text-sm" title={creator || 'Unknown'}>
                {creator || <span className="text-muted-foreground/50">Unknown</span>}
              </p>
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <Calendar className="h-3 w-3 shrink-0" />
                {formatDate(key.created_at)}
              </p>
            </div>
          );
        },
      },
      {
        id: 'actions',
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const key = row.original;
          return (
            <div className="text-right" onClick={(event) => event.stopPropagation()}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                    <MoreHorizontal className="h-4 w-4" />
                    <span className="sr-only">Open menu</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem onClick={() => handleRenameClick(key)}>
                    <Pencil className="mr-2 h-4 w-4" />
                    Rename Key
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => handleDeleteClick(key)}
                    className="text-red-600 dark:text-red-400 focus:text-red-600 dark:focus:text-red-400"
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete Key
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      {/* Main Card */}
      <Card className="border-border">
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <CardTitle>All SSH Keys</CardTitle>
              <CardDescription>
                Manage SSH keys across all organizations
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={handleRefresh} disabled={loading}>
                <RefreshCw className={cn("h-4 w-4 mr-2", loading && "animate-spin")} />
                Refresh
              </Button>
              <Button onClick={() => setAddDialogOpen(true)}>
                <Plus className="h-4 w-4 mr-2" />
                Add Key
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {error ? (
            <div className="mb-6 rounded-lg bg-destructive/10 p-4">
              <p className="text-sm text-destructive">{error}</p>
            </div>
          ) : null}

          <DataTable
            columns={columns}
            data={sshKeys}
            isLoading={loading}
            getRowId={(row) => row.id}
            rowSelection={rowSelection}
            onRowSelectionChange={setRowSelection}
            searchPlaceholder="Search by key name, fingerprint, or organization…"
            searchValue={searchTerm}
            onSearchChange={setSearchTerm}
            getSearchText={(key) =>
              `${key.name} ${key.fingerprint} ${key.organization_name} ${key.public_key}`
            }
            manualFiltering
            manualPagination
            pageCount={Math.max(1, totalPages)}
            pagination={{ pageIndex: Math.max(0, currentPage - 1), pageSize: itemsPerPage }}
            onPaginationChange={(updater) => {
              const current = { pageIndex: Math.max(0, currentPage - 1), pageSize: itemsPerPage };
              const next = typeof updater === 'function' ? updater(current) : updater;
              if (next.pageSize !== itemsPerPage) {
                setItemsPerPage(next.pageSize);
                setCurrentPage(1);
                return;
              }
              setCurrentPage(next.pageIndex + 1);
            }}
            pageSizeOptions={ITEMS_PER_PAGE_OPTIONS}
            bulkActions={[
              {
                id: 'delete',
                label: 'Delete Selected',
                variant: 'destructive',
                onClick: () => setBulkDeleteDialogOpen(true),
              },
            ]}
            toolbar={
              <>
                <Button variant="outline" size="sm" onClick={handleRefresh} disabled={loading}>
                  <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
                  Refresh
                </Button>
                <Button size="sm" onClick={() => setAddDialogOpen(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Key
                </Button>
              </>
            }
            emptyState={
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <IconStack aria-hidden="true" className="mb-4 h-24 w-22 text-primary">
                  <Key className="size-5 text-primary" />
                </IconStack>
                <h3 className="text-lg font-medium">No SSH keys found</h3>
                <p className="mt-1 text-muted-foreground">
                  {searchTerm ? 'Try adjusting your search terms' : 'No SSH keys have been added yet'}
                </p>
              </div>
            }
          />
        </CardContent>
      </Card>

      {/* Add Key Dialog */}
      <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>Add SSH Key</DialogTitle>
            <DialogDescription>
              Add an SSH key to a specific organization
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="organization">Organization</Label>
              <Select
                items={selectItems(organizations, (org) => org.id, (org) => org.name)}
                value={newKeyOrganizationId}
                onValueChange={setNewKeyOrganizationId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select organization" />
                </SelectTrigger>
                <SelectContent>
                  {organizations.map((org) => (
                    <SelectItem key={org.id} value={org.id}>
                      {org.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {formErrors.organization && (
                <p className="text-sm text-destructive">{formErrors.organization}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="name">Key Name</Label>
              <Input
                id="name"
                placeholder="My SSH Key"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
              />
              {formErrors.name && (
                <p className="text-sm text-destructive">{formErrors.name}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="publicKey">Public Key</Label>
              <Textarea
                id="publicKey"
                placeholder="ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQC... user@host"
                className="font-mono text-sm min-h-[120px]"
                value={newKeyPublicKey}
                onChange={(e) => setNewKeyPublicKey(e.target.value)}
              />
              {formErrors.publicKey && (
                <p className="text-sm text-destructive">{formErrors.publicKey}</p>
              )}
              <p className="text-sm text-muted-foreground">
                Supported formats: ssh-rsa, ssh-ed25519, ecdsa-sha2-*
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setAddDialogOpen(false);
                setNewKeyName('');
                setNewKeyPublicKey('');
                setNewKeyOrganizationId('');
                setFormErrors({});
              }}
            >
              Cancel
            </Button>
            <Button onClick={handleAddKey} disabled={isAdding}>
              {isAdding ? 'Adding...' : 'Add Key'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <div className="flex items-center gap-2">
              <div className="p-2 bg-destructive/10 rounded-lg">
                <AlertTriangle className="h-5 w-5 text-destructive" />
              </div>
              <AlertDialogTitle>Delete SSH Key</AlertDialogTitle>
            </div>
            <AlertDialogDescription>
              Are you sure you want to delete "{selectedKey?.name}" from "{selectedKey?.organization_name}"?
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 py-4">
            <div className="p-3 bg-muted rounded-lg space-y-2">
              <p className="text-sm font-medium text-foreground">
                This action will:
              </p>
              <ul className="text-sm space-y-1 list-disc list-inside">
                <li>Remove the key from the organization</li>
                <li>Delete the key from all cloud providers</li>
                <li>Prevent using this key for new VPS instances</li>
              </ul>
            </div>
            <p className="text-sm text-muted-foreground">
              <strong>Note:</strong> Existing VPS instances using this key will not be affected.
            </p>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleDeleteKey();
              }}
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? 'Deleting...' : 'Delete SSH Key'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Rename Dialog */}
      <Dialog open={renameDialogOpen} onOpenChange={setRenameDialogOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Rename SSH Key</DialogTitle>
            <DialogDescription>
              Renaming updates the label only — the key material and provider sync are unaffected.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="rename-key-name">Key Name</Label>
            <Input
              id="rename-key-name"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleRenameConfirm();
              }}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameDialogOpen(false)} disabled={isRenaming}>
              Cancel
            </Button>
            <Button onClick={handleRenameConfirm} disabled={isRenaming}>
              {isRenaming ? 'Renaming...' : 'Rename'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Delete Confirmation Dialog */}
      <AlertDialog open={bulkDeleteDialogOpen} onOpenChange={setBulkDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <div className="flex items-center gap-2">
              <div className="p-2 bg-destructive/10 rounded-lg">
                <AlertTriangle className="h-5 w-5 text-destructive" />
              </div>
              <AlertDialogTitle>Delete {selectedIds.length} SSH Key{selectedIds.length !== 1 ? 's' : ''}</AlertDialogTitle>
            </div>
            <AlertDialogDescription>
              This will remove the selected keys from their organizations and delete them from all cloud providers.
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBulkDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleBulkDeleteConfirm();
              }}
              disabled={isBulkDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isBulkDeleting ? 'Deleting...' : `Delete ${selectedIds.length} Key${selectedIds.length !== 1 ? 's' : ''}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
