import {
  Database,
  Edit2,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Unplug,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { ConfirmationDialog } from "@/components/admin/ConfirmationDialog";
import { Button } from "@/components/ui/button";
import { IconStack } from "@/components/shared/icon-stack";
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
import { Switch } from "@/components/ui/switch";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { apiClient } from "@/lib/api";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { platformKeys } from "@/hooks/usePlatform";

interface Volume {
  id: string;
  label: string;
  status: string;
  size_gb: number;
  region: string;
  encryption_enabled: boolean;
  hourly_price_computed: number;
  monthly_price: number;
  filesystem_path: string | null;
}

interface VolumePricing {
  is_active: boolean;
  per_gb_month: number;
  per_gb_hour: number;
  min_size_gb: number;
  max_size_gb: number;
  max_volumes_per_provider: number;
  current_count: number;
}

interface VolumesResponse {
  volumes: Volume[];
  pricing: VolumePricing;
}

export default function AppServerVolumesTab({ server }: { server: { id: string; label?: string } }) {
  const { formatPrice } = useMoneyFormat();
  const qc = useQueryClient();
  const formatCurrency = (value: number, fractionDigits = 2) =>
    formatPrice(value, { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits });
  const formatRate = (value: number) =>
    formatPrice(value, { minimumFractionDigits: 4, maximumFractionDigits: 4 });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: platformKeys.volumes(server.id),
    queryFn: async () => apiClient.get<VolumesResponse>(`/platform/servers/${server.id}/volumes`),
  });
  const volumes = data?.volumes ?? [];
  const pricing = data?.pricing ?? null;

  const [createOpen, setCreateOpen] = useState(false);
  const [createLabel, setCreateLabel] = useState("");
  const [createSize, setCreateSize] = useState("");
  const [createEncrypt, setCreateEncrypt] = useState(false);
  const [creating, setCreating] = useState(false);
  const [resizeTarget, setResizeTarget] = useState<Volume | null>(null);
  const [resizeSize, setResizeSize] = useState("");
  const [resizing, setResizing] = useState(false);
  const [detachTarget, setDetachTarget] = useState<Volume | null>(null);
  const [detaching, setDetaching] = useState(false);

  const canMutate = pricing === null || pricing.is_active !== false;
  const slotsRemaining = pricing ? Math.max(0, pricing.max_volumes_per_provider - volumes.length) : 0;
  const canAdd = canMutate && slotsRemaining > 0;
  const addDisabledReason = !pricing
    ? "Loading…"
    : !pricing.is_active
      ? "Volume sales are currently disabled. Contact support."
      : slotsRemaining <= 0
        ? `Maximum volumes per instance reached (${pricing.max_volumes_per_provider}).`
        : undefined;

  const createSizeNumber = useMemo(() => {
    const n = Number(createSize);
    return Number.isFinite(n) ? n : 0;
  }, [createSize]);
  const createPreview = useMemo(() => {
    if (!pricing || createSizeNumber <= 0) return null;
    return {
      monthly: pricing.per_gb_month * createSizeNumber,
      hourly: pricing.per_gb_hour * createSizeNumber,
    };
  }, [pricing, createSizeNumber]);
  const createInvalid = !pricing || !createLabel.trim() || createSizeNumber < pricing.min_size_gb || createSizeNumber > pricing.max_size_gb;

  const resizeSizeNumber = useMemo(() => {
    const n = Number(resizeSize);
    return Number.isFinite(n) ? n : 0;
  }, [resizeSize]);
  const resizePreview = useMemo(() => {
    if (!pricing || resizeSizeNumber <= 0) return null;
    return {
      monthly: pricing.per_gb_month * resizeSizeNumber,
      hourly: pricing.per_gb_hour * resizeSizeNumber,
    };
  }, [pricing, resizeSizeNumber]);
  const resizeInvalid = !resizeTarget || !pricing || resizeSizeNumber <= resizeTarget.size_gb || resizeSizeNumber > pricing.max_size_gb;

  const invalidate = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: platformKeys.volumes(server.id) }),
      qc.invalidateQueries({ queryKey: ["volumes"] }),
    ]);
    await refetch();
  };

  const handleCreate = async () => {
    if (!pricing || createInvalid) return;
    setCreating(true);
    try {
      await apiClient.post(`/platform/servers/${server.id}/volumes`, {
        label: createLabel.trim(),
        size_gb: createSizeNumber,
        encryption_enabled: createEncrypt,
      });
      toast.short(`Volume "${createLabel.trim()}" created`);
      setCreateOpen(false);
      await invalidate();
    } catch (err: any) {
      toast.errorDescribed("Failed to create volume", err?.message ?? "Unknown error");
    } finally {
      setCreating(false);
    }
  };

  const handleResize = async () => {
    if (!resizeTarget || resizeInvalid) return;
    setResizing(true);
    try {
      await apiClient.post(`/platform/servers/${server.id}/volumes/${resizeTarget.id}/resize`, {
        size_gb: resizeSizeNumber,
      });
      toast.short(`Volume "${resizeTarget.label}" resized to ${resizeSizeNumber} GB`);
      setResizeTarget(null);
      await invalidate();
    } catch (err: any) {
      toast.errorDescribed("Failed to resize volume", err?.message ?? "Unknown error");
    } finally {
      setResizing(false);
    }
  };

  const handleDetach = async () => {
    if (!detachTarget) return;
    setDetaching(true);
    try {
      await apiClient.post(`/platform/servers/${server.id}/volumes/${detachTarget.id}/detach`);
      toast.short(`Volume "${detachTarget.label}" detached`);
      setDetachTarget(null);
      await invalidate();
    } catch (err: any) {
      toast.errorDescribed("Failed to detach volume", err?.message ?? "Unknown error");
    } finally {
      setDetaching(false);
    }
  };

  if (isLoading && volumes.length === 0) {
    return <p className="text-sm text-muted-foreground">Loading volumes…</p>;
  }

  if (error) {
    return (
      <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10 space-y-3">
        <p className="text-sm text-muted-foreground">{(error as Error).message || "Failed to load volumes"}</p>
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          <RefreshCw className="h-3 w-3 mr-1.5" />
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <h3 className="text-sm font-medium">Volumes</h3>
          <p className="text-sm text-muted-foreground">
            Block storage on this App Platform server. This is a host block device, not a Docker named volume.
            After attach you must SSH in and run <span className="font-mono">mkfs</span> / <span className="font-mono">mount</span>.
            Reattach is never auto-mounted. Use <span className="font-mono">nofail</span> in <span className="font-mono">/etc/fstab</span> or the host (agent, Caddy, and every app) will hang on boot.
            Volumes bill hourly from your main wallet, alongside the server's monthly plan.
          </p>
          {pricing ? (
            <div className="text-xs text-muted-foreground">
              {formatRate(pricing.per_gb_month)}/GB-month ({formatRate(pricing.per_gb_hour)}/GB-hour). {pricing.current_count} of {pricing.max_volumes_per_provider} slots used.
            </div>
          ) : null}
        </div>
        <div className="flex gap-2 flex-shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setCreateLabel("");
              setCreateSize(String(pricing?.min_size_gb || 10));
              setCreateEncrypt(false);
              setCreateOpen(true);
            }}
            disabled={!canAdd}
            title={addDisabledReason ?? "Add a new volume"}
          >
            <Plus className="h-3 w-3 mr-1.5" />
            Add Volume
          </Button>
          <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isLoading}>
            <RefreshCw className={`h-3 w-3 mr-1.5 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {volumes.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia>
              <IconStack aria-hidden="true" className="mx-auto h-24 w-22 text-primary">
                <Database className="size-5 text-primary" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>No volumes attached</EmptyTitle>
            <EmptyDescription>Add a volume to expand this server&apos;s block storage.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-3">
          {volumes.map((vol) => (
            <div key={vol.id} className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Database className="h-4 w-4 text-muted-foreground" />
                    <span className="font-medium text-sm truncate">{vol.label}</span>
                    <span className="text-xs text-muted-foreground">{vol.status}</span>
                    {vol.encryption_enabled ? (
                      <span className="inline-flex items-center gap-1 text-xs text-primary">
                        <Lock className="h-3 w-3" /> Encrypted
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
                    <span>{vol.size_gb} GB</span>
                    <span className="font-mono">{vol.region}</span>
                    <span className="font-mono">{formatRate(vol.hourly_price_computed)}/hr</span>
                    <span className="font-mono">{formatCurrency(vol.monthly_price)}/mo</span>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setResizeTarget(vol);
                      setResizeSize(String(vol.size_gb + 1));
                    }}
                    disabled={!canMutate || vol.status !== "active"}
                  >
                    <Edit2 className="h-3 w-3 mr-1.5" />
                    Resize
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDetachTarget(vol)}
                    disabled={!canMutate || vol.status !== "active"}
                  >
                    <Unplug className="h-3 w-3 mr-1.5" />
                    Detach
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={(open) => (!open && !creating ? setCreateOpen(false) : null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add Volume</DialogTitle>
            <DialogDescription>
              Attach a new block device to {server.label ?? "this server"}. Billed hourly from the VPS wallet until deleted.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="platform-volume-label">Label</Label>
              <Input id="platform-volume-label" value={createLabel} onChange={(e) => setCreateLabel(e.target.value)} placeholder="e.g. data-disk" maxLength={32} disabled={creating} />
            </div>
            <div>
              <Label htmlFor="platform-volume-size">Size (GB)</Label>
              <Input id="platform-volume-size" type="number" value={createSize} onChange={(e) => setCreateSize(e.target.value)} min={pricing?.min_size_gb} max={pricing?.max_size_gb} disabled={creating} />
            </div>
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="platform-volume-encrypt" className="cursor-pointer">Encrypt this volume</Label>
              <Switch id="platform-volume-encrypt" checked={createEncrypt} onCheckedChange={setCreateEncrypt} disabled={creating} />
            </div>
            {createPreview ? (
              <div className="text-xs text-muted-foreground">
                Estimated {formatCurrency(createPreview.monthly)}/mo ({formatRate(createPreview.hourly)}/hr)
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>Cancel</Button>
            <Button onClick={() => void handleCreate()} disabled={creating || createInvalid}>
              {creating ? <><Loader2 className="h-3 w-3 mr-1.5 animate-spin" />Creating…</> : "Create Volume"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!resizeTarget} onOpenChange={(open) => (!open && !resizing ? setResizeTarget(null) : null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Resize volume</DialogTitle>
            <DialogDescription>
              {resizeTarget ? `Increase "${resizeTarget.label}". Volumes can only be grown.` : ""}
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor="platform-resize-size">New size (GB)</Label>
            <Input id="platform-resize-size" type="number" value={resizeSize} onChange={(e) => setResizeSize(e.target.value)} min={(resizeTarget?.size_gb ?? 0) + 1} max={pricing?.max_size_gb} disabled={resizing} />
          </div>
          {resizePreview ? (
            <div className="text-xs text-muted-foreground">
              New cost {formatCurrency(resizePreview.monthly)}/mo ({formatRate(resizePreview.hourly)}/hr)
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setResizeTarget(null)} disabled={resizing}>Cancel</Button>
            <Button onClick={() => void handleResize()} disabled={resizing || resizeInvalid}>
              {resizing ? <><Loader2 className="h-3 w-3 mr-1.5 animate-spin" />Resizing…</> : "Resize"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        isOpen={!!detachTarget}
        onClose={() => {
          if (!detaching) setDetachTarget(null);
        }}
        title={detachTarget ? `Detach volume "${detachTarget.label}"?` : "Detach volume?"}
        description="This detaches the volume from this App Platform server. Data is preserved and billing continues. Reattach never auto-mounts."
        confirmText={detaching ? "Detaching…" : "Detach"}
        variant="warning"
        onConfirm={() => void handleDetach()}
        isLoading={detaching}
      />
    </div>
  );
}
