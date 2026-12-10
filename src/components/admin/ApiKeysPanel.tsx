import { useCallback, useEffect, useMemo, useState } from 'react';
import { getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import { apiClient } from '@/lib/api';
import { toast } from '@/lib/toast';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Loader2, Search, ShieldBan, Eye, Gauge, Trash2 } from 'lucide-react';
import { DataGrid } from '@/components/data-grid/data-grid';
import { DataGridScrollArea } from '@/components/data-grid/data-grid-scroll-area';
import { DataGridTable } from '@/components/data-grid/data-grid-table';

interface ApiKeyEntry {
  id: string;
  keyPrefix: string;
  name: string;
  active: boolean;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string | null;
  requestCountTotal: number;
  userId: string;
  userEmail: string | null;
  userName: string | null;
  organizationId: string | null;
  organizationName: string | null;
  permissions?: unknown;
}

interface RateLimitOverride {
  id: string;
  apiKeyId: string;
  maxRequests: number;
  windowMs: number;
  reason: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ApiKeyDetailResponse {
  success: boolean;
  key: ApiKeyEntry;
  rateLimitOverride: RateLimitOverride | null;
}

export function ApiKeysPanel() {
  const [keys, setKeys] = useState<ApiKeyEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<string>('all');

  const [revokeTarget, setRevokeTarget] = useState<ApiKeyEntry | null>(null);
  const [revoking, setRevoking] = useState(false);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailKey, setDetailKey] = useState<ApiKeyEntry | null>(null);
  const [detailOverride, setDetailOverride] = useState<RateLimitOverride | null>(null);

  const [maxRequests, setMaxRequests] = useState('1000');
  const [windowMinutes, setWindowMinutes] = useState('1');
  const [overrideReason, setOverrideReason] = useState('');
  const [savingOverride, setSavingOverride] = useState(false);
  const [clearingOverride, setClearingOverride] = useState(false);

  const fetchKeys = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (activeFilter !== 'all') params.set('active', activeFilter);
      const res = await apiClient.get<{ keys: ApiKeyEntry[] }>(
        `/admin/api-keys?${params.toString()}`,
      );
      setKeys(res.keys || []);
    } catch (e: any) {
      toast.errorDescribed('Failed to load API keys', e.message);
    } finally {
      setLoading(false);
    }
  }, [search, activeFilter]);

  useEffect(() => {
    const timer = setTimeout(fetchKeys, 300);
    return () => clearTimeout(timer);
  }, [fetchKeys]);

  const openDetail = async (id: string) => {
    setDetailId(id);
    setDetailLoading(true);
    setDetailKey(null);
    setDetailOverride(null);
    try {
      const res = await apiClient.get<ApiKeyDetailResponse>(`/admin/api-keys/${id}`);
      setDetailKey(res.key);
      setDetailOverride(res.rateLimitOverride);
      if (res.rateLimitOverride) {
        setMaxRequests(String(res.rateLimitOverride.maxRequests));
        setWindowMinutes(String(Math.max(1, Math.round(res.rateLimitOverride.windowMs / 60000))));
        setOverrideReason(res.rateLimitOverride.reason || '');
      } else {
        setMaxRequests('1000');
        setWindowMinutes('1');
        setOverrideReason('');
      }
    } catch (e: any) {
      toast.errorDescribed('Failed to load API key', e.message);
      setDetailId(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await apiClient.post(`/admin/api-keys/${revokeTarget.id}/revoke`);
      toast.short(`Revoked "${revokeTarget.name}"`);
      setKeys((prev) => prev.filter((k) => k.id !== revokeTarget.id));
      if (detailId === revokeTarget.id) {
        setDetailId(null);
      }
      setRevokeTarget(null);
    } catch (e: any) {
      toast.errorDescribed('Failed to revoke key', e.message);
    } finally {
      setRevoking(false);
    }
  };

  const handleSaveOverride = async () => {
    if (!detailId) return;
    const max = Number(maxRequests);
    const window = Number(windowMinutes);
    if (!Number.isFinite(max) || max < 1 || !Number.isFinite(window) || window < 1) {
      toast.error('Max requests and window must be positive integers');
      return;
    }
    setSavingOverride(true);
    try {
      const res = await apiClient.put<{ success: boolean; override: RateLimitOverride }>(
        `/admin/api-keys/${detailId}/rate-limit-override`,
        {
          maxRequests: max,
          windowMinutes: window,
          reason: overrideReason.trim() || undefined,
        },
      );
      setDetailOverride(res.override);
      toast.success('Rate limit override saved');
    } catch (e: any) {
      toast.errorDescribed('Failed to save override', e.message);
    } finally {
      setSavingOverride(false);
    }
  };

  const handleClearOverride = async () => {
    if (!detailId) return;
    setClearingOverride(true);
    try {
      await apiClient.delete(`/admin/api-keys/${detailId}/rate-limit-override`);
      setDetailOverride(null);
      toast.success('Rate limit override cleared');
    } catch (e: any) {
      toast.errorDescribed('Failed to clear override', e.message);
    } finally {
      setClearingOverride(false);
    }
  };


  const columns = useMemo<ColumnDef<ApiKeyEntry>[]>(
    () => [
      {
        id: 'name',
        header: 'Name',
        cell: ({ row }) => {
          const key = row.original;
          return (
            <div className="flex flex-col">
              <span className="font-medium">{key.name || 'Unnamed'}</span>
              <span className="font-mono text-xs text-muted-foreground">{key.keyPrefix}…</span>
            </div>
          );
        },
      },
      {
        id: 'owner',
        header: 'Owner',
        cell: ({ row }) => (
          <span className="text-sm">{row.original.userEmail || row.original.userName || '—'}</span>
        ),
      },
      {
        id: 'organization',
        header: 'Organization',
        cell: ({ row }) => (
          <span className="text-sm">{row.original.organizationName || '—'}</span>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <Badge variant={row.original.active ? 'default' : 'secondary'}>
            {row.original.active ? 'Active' : 'Revoked'}
          </Badge>
        ),
      },
      {
        id: 'requests',
        header: 'Requests',
        cell: ({ row }) => (
          <span className="text-sm">{row.original.requestCountTotal.toLocaleString()}</span>
        ),
      },
      {
        id: 'lastUsed',
        header: 'Last Used',
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground">
            {row.original.lastUsedAt
              ? new Date(row.original.lastUsedAt).toLocaleDateString()
              : 'Never'}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '',
        cell: ({ row }) => {
          const key = row.original;
          return (
            <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
              <Button
                variant="ghost"
                size="sm"
                className="gap-1"
                onClick={() => openDetail(key.id)}
              >
                <Eye className="h-4 w-4" />
                Details
              </Button>
              {key.active && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive gap-1"
                  onClick={() => setRevokeTarget(key)}
                >
                  <ShieldBan className="h-4 w-4" />
                  Revoke
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    [],
  );

  const table = useReactTable({
    data: keys,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
  });

  return (
    <div className="space-y-4">
      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle>API Keys</CardTitle>
          <CardDescription>
            Admin visibility into every API key across the platform. Open a row for details and
            per-key rate limit overrides. Revoke keys that are leaked or no longer needed.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, email, or organization…"
                className="pl-9"
              />
            </div>
            <Select value={activeFilter} onValueChange={setActiveFilter}>
              <SelectTrigger className="w-full sm:w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Keys</SelectItem>
                <SelectItem value="true">Active Only</SelectItem>
                <SelectItem value="false">Inactive Only</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <DataGrid
            table={table}
            recordCount={keys.length}
            isLoading={loading}
            onRowClick={(row) => openDetail(row.id)}
            emptyMessage={
              <p className="py-4 text-center text-sm text-muted-foreground">No API keys found.</p>
            }
            tableLayout={{ dense: true, headerBackground: true, rowBorder: true }}
          >
            <DataGridScrollArea>
              <DataGridTable />
            </DataGridScrollArea>
          </DataGrid>
        </CardContent>
      </Card>

      <Dialog open={!!detailId} onOpenChange={(open) => !open && setDetailId(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>API Key Details</DialogTitle>
            <DialogDescription>
              Metadata, ownership, and optional per-key rate limit override.
            </DialogDescription>
          </DialogHeader>
          {detailLoading || !detailKey ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <div className="space-y-5">
              <div className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <p className="text-muted-foreground">Name</p>
                  <p className="font-medium">{detailKey.name || 'Unnamed'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Prefix</p>
                  <p className="font-mono text-xs">{detailKey.keyPrefix}…</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Owner</p>
                  <p>{detailKey.userEmail || detailKey.userName || '—'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Organization</p>
                  <p>{detailKey.organizationName || '—'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Status</p>
                  <Badge variant={detailKey.active ? 'default' : 'secondary'}>
                    {detailKey.active ? 'Active' : 'Revoked'}
                  </Badge>
                </div>
                <div>
                  <p className="text-muted-foreground">Total requests</p>
                  <p>{detailKey.requestCountTotal.toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Last used</p>
                  <p>
                    {detailKey.lastUsedAt
                      ? new Date(detailKey.lastUsedAt).toLocaleString()
                      : 'Never'}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Created</p>
                  <p>
                    {detailKey.createdAt
                      ? new Date(detailKey.createdAt).toLocaleString()
                      : '—'}
                  </p>
                </div>
                {detailKey.expiresAt && (
                  <div className="sm:col-span-2">
                    <p className="text-muted-foreground">Expires</p>
                    <p>{new Date(detailKey.expiresAt).toLocaleString()}</p>
                  </div>
                )}
                {detailKey.permissions != null && (
                  <div className="sm:col-span-2">
                    <p className="text-muted-foreground mb-1">Permissions</p>
                    <pre className="max-h-28 overflow-auto rounded-md bg-muted p-2 text-xs">
                      {JSON.stringify(detailKey.permissions, null, 2)}
                    </pre>
                  </div>
                )}
              </div>

              <div className="space-y-3 rounded-lg border border-border/70 p-4">
                <div className="flex items-center gap-2">
                  <Gauge className="h-4 w-4 text-primary" />
                  <p className="text-sm font-medium">Rate limit override</p>
                </div>
                {detailOverride ? (
                  <p className="text-xs text-muted-foreground">
                    Active: {detailOverride.maxRequests} requests /{' '}
                    {Math.round(detailOverride.windowMs / 60000)} min
                    {detailOverride.reason ? ` — ${detailOverride.reason}` : ''}
                    {detailOverride.expiresAt
                      ? ` (expires ${new Date(detailOverride.expiresAt).toLocaleString()})`
                      : ''}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No override — this key uses the default API rate limit policy.
                  </p>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="api-key-max-requests">Max requests</Label>
                    <Input
                      id="api-key-max-requests"
                      type="number"
                      min={1}
                      value={maxRequests}
                      onChange={(e) => setMaxRequests(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="api-key-window">Window (minutes)</Label>
                    <Input
                      id="api-key-window"
                      type="number"
                      min={1}
                      value={windowMinutes}
                      onChange={(e) => setWindowMinutes(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="api-key-reason">Reason (optional)</Label>
                    <Input
                      id="api-key-reason"
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Why this key needs a higher budget"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={handleSaveOverride} disabled={savingOverride}>
                    {savingOverride && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Save override
                  </Button>
                  {detailOverride && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleClearOverride}
                      disabled={clearingOverride}
                      className="gap-1"
                    >
                      {clearingOverride ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                      Clear override
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            {detailKey?.active && (
              <Button
                variant="destructive"
                onClick={() => {
                  setRevokeTarget(detailKey);
                }}
              >
                Revoke key
              </Button>
            )}
            <Button variant="outline" onClick={() => setDetailId(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!revokeTarget} onOpenChange={(open) => !open && setRevokeTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revoke API Key</DialogTitle>
            <DialogDescription>
              Are you sure you want to revoke &ldquo;{revokeTarget?.name}&rdquo; ({revokeTarget?.keyPrefix}…)? This
              action cannot be undone. Any application using this key will immediately lose access.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevokeTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleRevoke} disabled={revoking} className="gap-2">
              {revoking && <Loader2 className="h-4 w-4 animate-spin" />}
              Revoke Key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
