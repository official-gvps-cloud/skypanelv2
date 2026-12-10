import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Key, Plus } from 'lucide-react';
import { toast } from "@/lib/toast";
import { useLocation, useNavigate } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { StatCard } from '@/components/shared/stat-card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { SSHKeyForm } from '@/components/SSHKeys/SSHKeyForm';
import { DeleteSSHKeyDialog } from '@/components/SSHKeys/DeleteSSHKeyDialog';
import { Badge } from '@/components/reui/badge';
import type { OrganizationSSHKey } from '@/types/organizations';
import { apiClient } from '@/lib/api';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PageHero } from '@/components/layouts/PageHero';
import { IconStack } from '@/components/shared/icon-stack';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  SshKeysListToolbar,
  DEFAULT_SSH_KEYS_LIST_FILTERS,
  type SshKeysListFilterState,
} from '@/components/SSHKeys/SshKeysListToolbar';
import { SshKeysTable } from '@/components/SSHKeys/SshKeysTable';

const SSHKeys: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [keyToDelete, setKeyToDelete] = useState<OrganizationSSHKey | null>(null);
  const [listFilters, setListFilters] = useState<SshKeysListFilterState>(
    DEFAULT_SSH_KEYS_LIST_FILTERS,
  );
  const queryClient = useQueryClient();
  const highlightedKeyId = useMemo(() => {
    const searchParams = new URLSearchParams(location.search);
    const keyId = searchParams.get('keyId');
    return keyId && keyId.trim().length > 0 ? keyId : null;
  }, [location.search]);

  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    if (searchParams.get('create') !== '1') {
      return;
    }

    setIsAddDialogOpen(true);
    searchParams.delete('create');
    const nextSearch = searchParams.toString();
    navigate(
      {
        pathname: '/ssh-keys',
        search: nextSearch ? `?${nextSearch}` : '',
      },
      { replace: true },
    );
  }, [location.search, navigate]);

  const {
    data: sshKeys,
    isLoading,
    error,
  } = useQuery<OrganizationSSHKey[]>({
    queryKey: ['ssh-keys'],
    queryFn: async () => {
      const data = await apiClient.get<{ keys?: OrganizationSSHKey[] }>('/ssh-keys');
      return data.keys || [];
    },
  });

  const addKeyMutation = useMutation({
    mutationFn: async (data: { name: string; publicKey: string }) => {
      return apiClient.post('/ssh-keys', {
        name: data.name,
        publicKey: data.publicKey,
      });
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['ssh-keys'] });
      setIsAddDialogOpen(false);

      if (data.partialSuccess) {
        toast.warningDescribed(
          data.message || 'SSH key added with warnings',
          data.description || 'The key was added but some cloud providers could not be synchronized.',
        );
      } else {
        toast.successDescribed(
          data.message || 'SSH key added successfully',
          data.description || 'The key has been synchronized to all cloud providers.',
        );
      }
    },
    onError: (error: any) => {
      toast.errorDescribed('Failed to add SSH key', error.message);
    },
  });

  const deleteKeyMutation = useMutation({
    mutationFn: async (keyId: string) => {
      return apiClient.delete(`/ssh-keys/${keyId}`);
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['ssh-keys'] });
      setKeyToDelete(null);

      if (data.partialSuccess) {
        toast.warningDescribed(
          data.message || 'SSH key deleted with warnings',
          data.description || 'The key was removed but some cloud providers could not be synchronized.',
        );
      } else {
        toast.successDescribed(
          data.message || 'SSH key deleted successfully',
          data.description || 'The key has been removed from all cloud providers.',
        );
      }
    },
    onError: (error: any) => {
      toast.errorDescribed('Failed to delete SSH key', error.message);
      setKeyToDelete(null);
    },
  });

  const handleAddKey = async (data: { name: string; publicKey: string }) => {
    await addKeyMutation.mutateAsync(data);
  };

  const handleDeleteKey = async () => {
    if (keyToDelete) {
      await deleteKeyMutation.mutateAsync(keyToDelete.id);
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  const getProviderStatus = (key: OrganizationSSHKey) => {
    const providers: Array<'linode'> = [];
    if (key.linode_key_id) providers.push('linode');
    return providers;
  };

  const getProviderCount = (key: OrganizationSSHKey) => getProviderStatus(key).length;

  const getCreatorDisplayName = (key: OrganizationSSHKey) => {
    const creatorName = key.creator?.name?.trim();
    const creatorEmail = key.creator?.email?.trim();
    if (creatorName) return creatorName;
    if (creatorEmail) return creatorEmail;
    return 'Unknown user';
  };

  const filteredKeys = useMemo(() => {
    const keys = sshKeys ?? [];
    const q = listFilters.searchTerm.trim().toLowerCase();
    if (!q) return keys;

    const testField = (field: string) => {
      switch (listFilters.searchOperator) {
        case 'not_contains':
          return !field.includes(q);
        case 'starts_with':
          return field.startsWith(q);
        case 'ends_with':
          return field.endsWith(q);
        case 'is':
          return field === q;
        case 'contains':
        default:
          return field.includes(q);
      }
    };

    return keys.filter((key) => {
      const name = (key.name ?? '').toLowerCase();
      const fingerprint = (key.fingerprint ?? '').toLowerCase();
      if (listFilters.searchOperator === 'not_contains') {
        return testField(name) && testField(fingerprint);
      }
      return testField(name) || testField(fingerprint);
    });
  }, [sshKeys, listFilters]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-5 sm:p-6">
          <Skeleton className="mb-3 h-6 w-32" />
          <Skeleton className="mb-2 h-10 w-3/4" />
          <Skeleton className="h-5 w-2/3" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {[1, 2].map((i) => (
            <Card key={i} className="border-l-2 border-l-primary/40">
              <CardContent className="flex flex-col gap-4">
                <Skeleton className="h-4 w-24" />
                <div className="space-y-2.5">
                  <Skeleton className="h-8 w-32" />
                  <Separator />
                  <Skeleton className="h-3 w-40" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6">
        <PageHero
          description="Manage SSH keys for the active organization across all cloud providers"
          decoration={
            <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
              <Key className="absolute right-10 top-10 h-32 w-32 rotate-12" />
            </div>
          }
        />
        <Alert variant="destructive">
          <AlertDescription>
            Failed to load SSH keys. Please try again later.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHero
        description="Manage SSH keys for the active organization across all cloud providers. Keys are automatically synchronized when you create VPS instances."
        decoration={
          <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
            <Key className="absolute right-10 top-10 h-32 w-32 rotate-12" />
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard
          title="Total Keys"
          value={String(sshKeys?.length || 0)}
          context={
            <Badge
              variant={(sshKeys?.length || 0) > 0 ? 'success-light' : 'secondary'}
              className="font-normal"
            >
              <span className="tabular-nums font-medium">{sshKeys?.length || 0}</span>
              {' '}
              configured
            </Badge>
          }
        />
        <StatCard
          title="Filtered"
          value={String(filteredKeys.length)}
          context={
            <>
              of{' '}
              <span className="text-foreground font-medium tabular-nums">
                {sshKeys?.length || 0}
              </span>{' '}
              key{(sshKeys?.length || 0) === 1 ? '' : 's'} shown
            </>
          }
        />
      </div>

      <SshKeysListToolbar
        filters={listFilters}
        onFiltersChange={setListFilters}
        onAdd={() => setIsAddDialogOpen(true)}
      />

      {!sshKeys || sshKeys.length === 0 ? (
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-14 ring-1 ring-foreground/10">
          <EmptyHeader>
            <EmptyMedia>
              <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                <Key className="size-5 text-primary" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>No SSH keys yet</EmptyTitle>
            <EmptyDescription>
              Add your first organization SSH key to use it when creating VPS instances in this organization.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={() => setIsAddDialogOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Add SSH Key
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <SshKeysTable
          keys={filteredKeys}
          highlightedKeyId={highlightedKeyId}
          deletingKeyId={deleteKeyMutation.isPending ? keyToDelete?.id ?? null : null}
          onDelete={setKeyToDelete}
          getProviderCount={getProviderCount}
          getCreatorDisplayName={getCreatorDisplayName}
          formatDate={formatDate}
        />
      )}

      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle>Add SSH Key</DialogTitle>
            <DialogDescription>
              Add a new SSH key for the active organization. It will be available when creating VPS instances across all cloud providers.
            </DialogDescription>
          </DialogHeader>
          <SSHKeyForm
            onSubmit={handleAddKey}
            isLoading={addKeyMutation.isPending}
            onCancel={() => setIsAddDialogOpen(false)}
          />
        </DialogContent>
      </Dialog>

      {keyToDelete && (
        <DeleteSSHKeyDialog
          isOpen={!!keyToDelete}
          keyName={keyToDelete.name}
          providers={getProviderStatus(keyToDelete)}
          onConfirm={handleDeleteKey}
          onCancel={() => setKeyToDelete(null)}
          isLoading={deleteKeyMutation.isPending}
        />
      )}
    </div>
  );
};

export default SSHKeys;
