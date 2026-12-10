import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Database,
  Loader2,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { toast } from "@/lib/toast";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import {
  Card,
  CardContent,
} from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { StatCard } from '@/components/shared/stat-card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/reui/badge';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  selectItems,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ConfirmationDialog } from '@/components/admin/ConfirmationDialog';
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
  VolumesListToolbar,
  DEFAULT_VOLUMES_LIST_FILTERS,
  type VolumesListFilterState,
} from '@/components/volumes/VolumesListToolbar';
import { VolumesTable } from '@/components/volumes/VolumesTable';
import { apiClient } from '@/lib/api';
import { getProviderDisplayName } from '@/lib/providerErrors';
import { BRAND_NAME } from '@/lib/brand';
import { useVpsProductStatus } from '@/hooks/useHosting';
import { usePlatformStatus } from '@/hooks/usePlatform';

interface Volume {
  id: string;
  vps_id: string | null;
  vps_label: string | null;
  platform_server_id?: string | null;
  platform_server_label?: string | null;
  target_kind?: 'vps' | 'platform';
  provider_volume_id: string;
  label: string;
  region: string;
  size_gb: number;
  status: string;
  encryption_enabled: boolean;
  filesystem_path: string | null;
  hourly_price_computed: number;
  monthly_price: number;
  created_at: string;
  updated_at: string;
}

interface CustomerInstance {
  id: string;
  label: string;
  status: string;
  region: string;
  kind: 'vps' | 'platform';
  platformServerId?: string;
}

interface VolumesResponse {
  volumes: Volume[];
  pricing: {
    is_active: boolean;
    per_gb_month: number;
    per_gb_hour: number;
    min_size_gb: number;
    max_size_gb: number;
    max_volumes_per_provider: number;
    current_count: number;
  };
}

// Mirrors the shape returned by GET /api/vps (instances.ts). Region lives
// under `configuration.region` (top-level `region` is only populated for
// rows whose Linode detail fetch succeeded).
interface RawCustomerInstance {
  id: string;
  label: string;
  status: string;
  region?: string | null;
  configuration?: { region?: string | null } | null;
}

interface InstancesResponse {
  instances?: RawCustomerInstance[];
}

const HOURS_PER_MONTH = 730;

const Volumes: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { data: vpsStatus } = useVpsProductStatus();
  const { data: platformStatus } = usePlatformStatus();
  const vpsEnabled = vpsStatus?.enabled === true;
  const platformEnabled = platformStatus?.enabled === true;
  const { formatPrice } = useMoneyFormat();
  const fmtMoney = (n: number | string | undefined | null, digits = 4): string => {
    if (n === null || n === undefined || n === "") return formatPrice(0, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    const num = typeof n === "number" ? n : parseFloat(n);
    if (Number.isNaN(num)) return formatPrice(0, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    return formatPrice(num, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  };
  const queryClient = useQueryClient();
  // Whitelabel copy: BRAND_NAME is the company name; `providerName` is the
  // upstream (Linode-style) whitelabel name for the "another ... instance in
  // the same region" phrasing. Falls back to the literal "Provider" when the
  // org has not configured a custom upstream name.
  const providerName = getProviderDisplayName(undefined);

  const [listFilters, setListFilters] = useState<VolumesListFilterState>(
    DEFAULT_VOLUMES_LIST_FILTERS,
  );

  // Create dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    vps_id: '',
    label: '',
    size_gb: 50,
    encryption_enabled: false,
  });
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    if (searchParams.get('create') !== '1') {
      return;
    }

    setCreateOpen(true);
    searchParams.delete('create');
    const nextSearch = searchParams.toString();
    navigate(
      {
        pathname: '/volumes',
        search: nextSearch ? `?${nextSearch}` : '',
      },
      { replace: true },
    );
  }, [location.search, navigate]);

  // Resize dialog state
  const [resizeTarget, setResizeTarget] = useState<Volume | null>(null);
  const [resizeSize, setResizeSize] = useState<number>(0);
  const [resizing, setResizing] = useState(false);

  // Detach confirm state
  const [detachTarget, setDetachTarget] = useState<Volume | null>(null);
  const [detaching, setDetaching] = useState(false);

  // Delete confirm state
  const [deleteTarget, setDeleteTarget] = useState<Volume | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Attach dialog state (detached volume → pick a same-region VPS)
  const [attachTarget, setAttachTarget] = useState<Volume | null>(null);
  const [attachVpsId, setAttachVpsId] = useState<string>('');
  const [attaching, setAttaching] = useState(false);

  // --- Queries ---

  const {
    data: volumesData,
    isLoading: volumesLoading,
    error: volumesError,
    refetch: refetchVolumes,
  } = useQuery<VolumesResponse>({
    queryKey: ['volumes', vpsEnabled],
    queryFn: async () => {
      const path = vpsEnabled ? '/vps/volumes' : '/platform/volumes';
      return apiClient.get<VolumesResponse>(path);
    },
    enabled: vpsEnabled || platformEnabled,
  });

  const { data: instancesData } = useQuery<CustomerInstance[]>({
    queryKey: ['customer-instances', vpsEnabled, platformEnabled],
    enabled: vpsEnabled || platformEnabled,
    queryFn: async () => {
      const targets: CustomerInstance[] = [];
      if (vpsEnabled) {
        const data = await apiClient.get<InstancesResponse>('/vps');
        for (const i of data.instances ?? []) {
          targets.push({
            id: i.id,
            label: i.label,
            status: i.status,
            region: i.configuration?.region ?? i.region ?? '',
            kind: 'vps',
          });
        }
      }
      if (platformEnabled) {
        const data = await apiClient.get<{ servers: Array<{ id: string; label: string; status: string; region?: string }> }>('/platform/servers');
        for (const server of data.servers ?? []) {
          if (server.status === 'destroyed' || server.status === 'provisioning') continue;
          targets.push({
            id: `platform:${server.id}`,
            label: `${server.label} · App Platform`,
            status: server.status,
            region: server.region ?? '',
            kind: 'platform',
            platformServerId: server.id,
          });
        }
      }
      return targets;
    },
  });

  const volumes = (volumesData?.volumes ?? []).map((volume) => ({
    ...volume,
    vps_label: volume.platform_server_id
      ? `${volume.platform_server_label || volume.vps_label || 'App Platform'} · App Platform`
      : volume.vps_label,
  }));
  const pricing = volumesData?.pricing ?? null;
  const instances = instancesData ?? [];

  const resolveTarget = (pickerId: string) => {
    const target = instances.find((i) => i.id === pickerId);
    if (!target) return null;
    return target;
  };

  const createOrAttachPath = (target: CustomerInstance, kind: 'create' | 'attach') => {
    if (target.kind === 'platform' && target.platformServerId) {
      return kind === 'create'
        ? `/platform/servers/${target.platformServerId}/volumes`
        : `/platform/servers/${target.platformServerId}/volumes/attach`;
    }
    return kind === 'create'
      ? `/vps/${target.id}/volumes`
      : `/vps/${target.id}/volumes/attach`;
  };

  // --- Derived ---

  const eligibleInstances = (region?: string) =>
    instances.filter((i) => !region || i.region === region);

  const filteredVolumes = useMemo(() => {
    const {
      searchTerm,
      searchOperator,
      attachmentFilter,
      attachmentOperator,
    } = listFilters;

    return volumes.filter((v) => {
      const isAttached = v.vps_id !== null;
      if (attachmentFilter !== 'all') {
        const match =
          attachmentFilter === 'attached' ? isAttached : !isAttached;
        if (attachmentOperator === 'is_not' ? match : !match) return false;
      }

      const q = searchTerm.trim().toLowerCase();
      if (!q) return true;

      const label = (v.label ?? '').toLowerCase();
      const region = (v.region ?? '').toLowerCase();
      const vpsLabel = (v.vps_label ?? '').toLowerCase();

      const testField = (field: string) => {
        switch (searchOperator) {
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

      if (searchOperator === 'not_contains') {
        return testField(label) && testField(region) && testField(vpsLabel);
      }
      return testField(label) || testField(region) || testField(vpsLabel);
    });
  }, [volumes, listFilters]);

  const counts = useMemo(
    () => ({
      all: volumes.length,
      attached: volumes.filter((v) => v.vps_id !== null).length,
      detached: volumes.filter((v) => v.vps_id === null).length,
      capacity: volumes.reduce((sum, v) => sum + (v.size_gb ?? 0), 0),
    }),
    [volumes],
  );

  // --- Mutations ---

  const createMutation = useMutation({
    mutationFn: async (input: {
      vps_id: string;
      label: string;
      size_gb: number;
      encryption_enabled: boolean;
    }) => {
      const target = resolveTarget(input.vps_id);
      if (!target) throw new Error('Select a target instance');
      return apiClient.post(createOrAttachPath(target, 'create'), {
        label: input.label.trim(),
        size_gb: input.size_gb,
        encryption_enabled: input.encryption_enabled,
      });
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['volumes'] });
      setCreateOpen(false);
      setCreateForm({
        vps_id: '',
        label: '',
        size_gb: 50,
        encryption_enabled: false,
      });
      toast.short(`Volume "${data?.volume?.label ?? createForm.label}" created and attached`);
    },
    onError: (err: any) => {
      toast.errorDescribed('Failed to create volume', err?.message ?? "Unknown error");
    },
  });

  const attachMutation = useMutation({
    mutationFn: async (input: { vps_id: string; volume_id: string }) => {
      const target = resolveTarget(input.vps_id);
      if (!target) throw new Error('Select a target instance');
      return apiClient.post(createOrAttachPath(target, 'attach'), {
        volume_id: input.volume_id,
      });
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['volumes'] });
      setAttachTarget(null);
      setAttachVpsId('');
      toast.short(`Volume "${data?.volume?.label ?? attachTarget?.label}" attached`);
    },
    onError: (err: any) => {
      toast.errorDescribed('Failed to attach volume', err?.message ?? "Unknown error");
    },
  });

  const detachMutation = useMutation({
    mutationFn: async (input: { vps_id: string; volume_id: string; platform_server_id?: string | null }) => {
      if (input.platform_server_id) {
        return apiClient.post(
          `/platform/servers/${input.platform_server_id}/volumes/${input.volume_id}/detach`,
        );
      }
      return apiClient.post(
        `/vps/${input.vps_id}/volumes/${input.volume_id}/detach`,
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['volumes'] });
      setDetachTarget(null);
      toast.short(`Volume "${detachTarget?.label}" detached`);
    },
    onError: (err: any) => {
      toast.errorDescribed('Failed to detach volume', err?.message ?? "Unknown error");
    },
  });

  const resizeMutation = useMutation({
    mutationFn: async (input: { volume_id: string; size_gb: number }) => {
      const path = vpsEnabled
        ? `/vps/volumes/${input.volume_id}/resize`
        : `/platform/volumes/${input.volume_id}/resize`;
      return apiClient.post(path, { size_gb: input.size_gb });
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['volumes'] });
      setResizeTarget(null);
      toast.short(`Volume "${data?.volume?.label ?? resizeTarget?.label}" resized to ${resizeSize} GB`);
    },
    onError: (err: any) => {
      toast.errorDescribed('Failed to resize volume', err?.message ?? "Unknown error");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (input: { volume_id: string }) => {
      const path = vpsEnabled
        ? `/vps/volumes/${input.volume_id}`
        : `/platform/volumes/${input.volume_id}`;
      return apiClient.delete(path);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['volumes'] });
      setDeleteTarget(null);
      toast.short(`Volume "${deleteTarget?.label}" deleted`);
    },
    onError: (err: any) => {
      toast.errorDescribed('Failed to delete volume', err?.message ?? "Unknown error");
    },
  });

  // --- Handlers ---

  const openResize = (vol: Volume) => {
    setResizeTarget(vol);
    setResizeSize(vol.size_gb + 10);
  };

  const closeResize = () => {
    if (resizing) return;
    setResizeTarget(null);
  };

  const handleCreate = async () => {
    if (!createForm.vps_id) {
      toast.error('Select a target instance');
      return;
    }
    if (!createForm.label.trim()) {
      toast.error('Label is required');
      return;
    }
    if (!pricing) {
      toast.error('Pricing not loaded yet');
      return;
    }
    if (
      createForm.size_gb < pricing.min_size_gb ||
      createForm.size_gb > pricing.max_size_gb
    ) {
      toast.critical(`Size must be between ${pricing.min_size_gb} and ${pricing.max_size_gb} GB`);
      return;
    }
    setCreating(true);
    try {
      await createMutation.mutateAsync({
        vps_id: createForm.vps_id,
        label: createForm.label,
        size_gb: createForm.size_gb,
        encryption_enabled: createForm.encryption_enabled,
      });
    } finally {
      setCreating(false);
    }
  };

  const handleDetach = async () => {
    if (!detachTarget || !detachTarget.vps_id) return;
    setDetaching(true);
    try {
      await detachMutation.mutateAsync({
        vps_id: detachTarget.vps_id,
        volume_id: detachTarget.id,
        platform_server_id: detachTarget.platform_server_id,
      });
    } finally {
      setDetaching(false);
    }
  };

  const handleAttach = async () => {
    if (!attachTarget || !attachVpsId) return;
    setAttaching(true);
    try {
      await attachMutation.mutateAsync({
        vps_id: attachVpsId,
        volume_id: attachTarget.id,
      });
    } finally {
      setAttaching(false);
    }
  };

  const handleResize = async () => {
    if (!resizeTarget) return;
    if (resizeSize <= resizeTarget.size_gb) {
      toast.error('New size must be larger than current size');
      return;
    }
    if (pricing && resizeSize > pricing.max_size_gb) {
      toast.critical(`Maximum volume size is ${pricing.max_size_gb} GB`);
      return;
    }
    setResizing(true);
    try {
      await resizeMutation.mutateAsync({
        volume_id: resizeTarget.id,
        size_gb: resizeSize,
      });
    } finally {
      setResizing(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteMutation.mutateAsync({
        volume_id: deleteTarget.id,
      });
    } finally {
      setDeleting(false);
    }
  };

  const openAttachDialog = (vol: Volume) => {
    setAttachTarget(vol);
    setAttachVpsId('');
  };

  const resizePreviewMonthly = pricing ? pricing.per_gb_month * resizeSize : 0;
  const resizePreviewHourly = pricing ? pricing.per_gb_hour * resizeSize : 0;
  const resizeInvalid =
    !resizeTarget ||
    resizeSize <= (resizeTarget?.size_gb ?? 0) ||
    (pricing ? resizeSize > pricing.max_size_gb : false);

  // --- Loading / error states ---

  if (volumesLoading && volumes.length === 0) {
    return (
      <div className="space-y-6">
        <div className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-5 sm:p-6">
          <Skeleton className="h-6 w-32 mb-3" />
          <Skeleton className="h-10 w-1/2 mb-2" />
          <Skeleton className="h-5 w-2/3" />
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {[1, 2, 3].map((i) => (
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
        <Card className="border-l-2 border-l-primary/40">
          <CardContent className="p-6">
            <Skeleton className="h-64 w-full" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (volumesError) {
    return (
      <div className="space-y-6">
        <PageHero
          description={`Manage Block Storage volumes across all your instances on ${BRAND_NAME}.`}
          decoration={
            <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
              <Database className="absolute right-10 top-10 h-32 w-32 rotate-12" />
            </div>
          }
        />
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            Failed to load volumes.{' '}
            <Button
              variant="link"
              size="sm"
              className="px-0"
              onClick={() => refetchVolumes()}
            >
              <RefreshCw className="h-3 w-3 mr-1" />
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  // --- Render ---

  return (
    <div className="space-y-6">
      <PageHero
        description={
          <>
            Manage Block Storage volumes across all your instances on{' '}
            {BRAND_NAME}. Detach a volume to make it portable, then attach it
            to another {providerName} instance in the same region.
          </>
        }
        decoration={
          <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
            <Database className="absolute right-10 top-10 h-32 w-32 rotate-12" />
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          title="Total Volumes"
          value={String(counts.all)}
          context={
            <Badge
              variant={counts.attached > 0 ? 'success-light' : 'secondary'}
              className="font-normal"
            >
              <span className="tabular-nums font-medium">{counts.attached}</span>
              {' '}
              attached
            </Badge>
          }
        />
        <StatCard
          title="Detached"
          value={String(counts.detached)}
          context="Portable, ready to attach"
        />
        <StatCard
          title="Total Capacity"
          value={`${counts.capacity} GB`}
          context={
            <>
              of{' '}
              <span className="text-foreground font-medium tabular-nums">
                {filteredVolumes.length}
              </span>{' '}
              volume{filteredVolumes.length === 1 ? '' : 's'} shown
            </>
          }
        />
      </div>

      <VolumesListToolbar
        filters={listFilters}
        onFiltersChange={setListFilters}
        onCreate={() => setCreateOpen(true)}
        createDisabled={!pricing?.is_active}
      />

      {volumes.length === 0 ? (
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-14 ring-1 ring-foreground/10">
          <EmptyHeader>
            <EmptyMedia>
              <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                <Database className="size-5 text-primary" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>No volumes yet</EmptyTitle>
            <EmptyDescription>
              Create your first volume to attach Block Storage to one of your
              instances on {BRAND_NAME}.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
              disabled={!pricing?.is_active}
            >
              <Plus className="mr-2 h-4 w-4" />
              Create Volume
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <VolumesTable
          volumes={filteredVolumes}
          pricing={
            pricing
              ? {
                  per_gb_month: pricing.per_gb_month,
                  per_gb_hour: pricing.per_gb_hour,
                }
              : null
          }
          isLoading={volumesLoading}
          eligibleCountForRegion={(region) => eligibleInstances(region).length}
          onAttach={openAttachDialog}
          onDetach={(volume) => setDetachTarget(volume as Volume)}
          onResize={(volume) => openResize(volume as Volume)}
          onDelete={(volume) => setDeleteTarget(volume as Volume)}
        />
      )}

      {/* Create dialog */}
      <Dialog open={createOpen} onOpenChange={(o) => !o && setCreateOpen(false)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Create Volume</DialogTitle>
            <DialogDescription>
              Provision a new Block Storage volume on {BRAND_NAME} and attach
              it to one of your instances.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div>
              <Label>Target instance</Label>
              <Select
                items={selectItems(
                  instances,
                  (i) => i.id,
                  (i) => `${i.label} (${i.region}) — ${i.status}`,
                )}
                value={createForm.vps_id}
                onValueChange={(v) =>
                  setCreateForm((f) => ({ ...f, vps_id: v }))
                }
                disabled={creating || instances.length === 0}
              >
                <SelectTrigger className="w-full min-w-0">
                  <SelectValue
                    placeholder={
                      instances.length === 0
                        ? 'No instances available'
                        : 'Select an instance'
                    }
                  />
                </SelectTrigger>
                <SelectContent position="popper" className="w-[var(--radix-select-trigger-width)]">
                  {instances.map((i) => (
                    <SelectItem
                      key={i.id}
                      value={i.id}
                      disabled={i.status === 'offline' || i.status === 'destroyed'}
                      className="min-w-0"
                    >
                      <span className="block truncate">
                        {i.label} ({i.region}) — {i.status}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="vol-label">Label</Label>
              <Input
                id="vol-label"
                value={createForm.label}
                onChange={(e) =>
                  setCreateForm((f) => ({ ...f, label: e.target.value }))
                }
                placeholder="e.g. data-disk"
                maxLength={32}
                disabled={creating}
              />
            </div>
            <div>
              <Label htmlFor="vol-size">
                Size (GB) — {pricing ? `${pricing.min_size_gb}–${pricing.max_size_gb}` : '...'}
              </Label>
              <Input
                id="vol-size"
                type="number"
                min={pricing?.min_size_gb ?? 10}
                max={pricing?.max_size_gb ?? 10240}
                value={createForm.size_gb}
                onChange={(e) =>
                  setCreateForm((f) => ({
                    ...f,
                    size_gb: parseInt(e.target.value, 10) || 0,
                  }))
                }
                disabled={creating}
              />
              {pricing ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  ~{fmtMoney(pricing.per_gb_month * createForm.size_gb, 2)}/mo ≈{' '}
                  {fmtMoney(
                    (pricing.per_gb_month / HOURS_PER_MONTH) * createForm.size_gb,
                    6,
                  )}
                  /hr
                </p>
              ) : null}
            </div>
            <div className="flex items-center gap-3">
              <Switch
                checked={createForm.encryption_enabled}
                onCheckedChange={(v) =>
                  setCreateForm((f) => ({ ...f, encryption_enabled: v }))
                }
                disabled={creating}
              />
              <Label className="cursor-pointer">
                Encrypt this volume (data at rest)
              </Label>
            </div>
            <div className="rounded-md border border-border border-l-2 border-l-[var(--warning)] bg-card p-3 text-xs text-foreground space-y-1.5">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-3.5 w-3.5 mt-0.5 flex-shrink-0 text-[var(--warning)]" />
                <div>Once a volume is set as encrypted it cannot be undone.</div>
              </div>
              <div>
                Encryption overhead may impact volume IOPS performance.
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setCreateOpen(false)}
              disabled={creating}
            >
              Cancel
            </Button>
            <Button onClick={handleCreate} disabled={creating}>
              {creating && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Create Volume
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Resize dialog */}
      <Dialog open={!!resizeTarget} onOpenChange={(o) => !o && closeResize()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Resize volume</DialogTitle>
            <DialogDescription>
              Grow-only resize for {resizeTarget?.label}. Current size:{' '}
              {resizeTarget?.size_gb} GB.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div>
              <Label htmlFor="vol-resize-size">New size (GB)</Label>
              <Input
                id="vol-resize-size"
                type="number"
                min={(resizeTarget?.size_gb ?? 0) + 1}
                max={pricing?.max_size_gb ?? 10240}
                value={resizeSize}
                onChange={(e) =>
                  setResizeSize(parseInt(e.target.value, 10) || 0)
                }
                disabled={resizing}
              />
            </div>
            {pricing ? (
              <div className="rounded-md border p-3 text-xs">
                <div>
                  New monthly cost:{' '}
                  <span className="font-mono">
                    {fmtMoney(resizePreviewMonthly, 2)}
                  </span>
                </div>
                <div>
                  New hourly cost:{' '}
                  <span className="font-mono">
                    {fmtMoney(resizePreviewHourly, 6)}
                  </span>
                </div>
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={closeResize}
              disabled={resizing}
            >
              Cancel
            </Button>
            <Button onClick={handleResize} disabled={resizing || resizeInvalid}>
              {resizing && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Resize
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Attach dialog */}
      <Dialog
        open={!!attachTarget}
        onOpenChange={(o) => !o && setAttachTarget(null)}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Attach volume</DialogTitle>
            <DialogDescription>
              Attach the detached volume "{attachTarget?.label}" to one of your{' '}
              {attachTarget?.region} instances.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div>
              <Label>Target instance</Label>
              <Select
                items={selectItems(
                  attachTarget ? eligibleInstances(attachTarget.region) : [],
                  (i) => i.id,
                  (i) => `${i.label} (${i.region}) — ${i.status}`,
                )}
                value={attachVpsId}
                onValueChange={setAttachVpsId}
                disabled={attaching}
              >
                <SelectTrigger className="w-full min-w-0">
                  <SelectValue placeholder="Select an instance" />
                </SelectTrigger>
                <SelectContent position="popper" className="w-[var(--radix-select-trigger-width)]">
                  {(attachTarget ? eligibleInstances(attachTarget.region) : []).map(
                    (i) => (
                      <SelectItem key={i.id} value={i.id} className="min-w-0">
                        <span className="block truncate">
                          {i.label} ({i.region}) — {i.status}
                        </span>
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
              {attachTarget &&
              eligibleInstances(attachTarget.region).length === 0 ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  You have no instances in {attachTarget.region} to attach this
                  volume to. Create one first.
                </p>
              ) : null}
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setAttachTarget(null)}
              disabled={attaching}
            >
              Cancel
            </Button>
            <Button
              onClick={handleAttach}
              disabled={attaching || !attachVpsId}
            >
              {attaching && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Attach
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detach confirmation */}
      <ConfirmationDialog
        isOpen={!!detachTarget}
        onClose={() => {
          if (!detaching) setDetachTarget(null);
        }}
        title={
          detachTarget
            ? `Detach volume "${detachTarget.label}"?`
            : 'Detach volume?'
        }
        description={`This detaches the volume from ${detachTarget?.vps_label ?? 'the instance'} on ${BRAND_NAME}; data is preserved and billing continues. You can attach it to another ${providerName} instance in the same region from this page.`}
        confirmText={detaching ? 'Detaching...' : 'Detach'}
        variant="warning"
        onConfirm={handleDetach}
        isLoading={detaching}
      />

      {/* Delete confirmation */}
      <ConfirmationDialog
        isOpen={!!deleteTarget}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        title={
          deleteTarget
            ? `Delete volume "${deleteTarget.label}"?`
            : 'Delete volume?'
        }
        description={
          deleteTarget?.vps_id
            ? `This will detach the volume from ${deleteTarget?.vps_label ?? 'the instance'}, permanently delete all data, and stop billing for this volume on ${BRAND_NAME}. This action cannot be undone.`
            : `This permanently deletes the detached volume "${deleteTarget?.label ?? ''}" and all its data, and stops billing for it on ${BRAND_NAME}. This action cannot be undone.`
        }
        confirmText={deleting ? 'Deleting...' : 'Delete Permanently'}
        variant="destructive"
        onConfirm={handleDelete}
        isLoading={deleting}
      />
</div>
  );
};

export default Volumes;