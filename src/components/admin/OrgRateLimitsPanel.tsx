import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { apiClient } from '@/lib/api';
import { toast } from '@/lib/toast';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, Plus, Search, Trash2 } from 'lucide-react';
import {
  DataTable,
  DataTableColumnHeader,
} from '@/components/data-table';

interface OrgOverride {
  id: string;
  organizationId: string;
  organizationName?: string;
  maxRequests: number;
  windowMs: number;
  reason: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface OrgSearchResult {
  id: string;
  name: string;
  slug?: string;
}

const EMPTY_OVERRIDES: OrgOverride[] = [];

export function OrgRateLimitsPanel() {
  const [overrides, setOverrides] = useState<OrgOverride[]>(EMPTY_OVERRIDES);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<OrgSearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [selectedOrg, setSelectedOrg] = useState<OrgSearchResult | null>(null);

  const [maxRequests, setMaxRequests] = useState('');
  const [windowSeconds, setWindowSeconds] = useState('60');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchOverrides = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get<{ overrides: OrgOverride[] }>(
        '/admin/rate-limits/organizations/overrides',
      );
      setOverrides(res.overrides?.length ? res.overrides : EMPTY_OVERRIDES);
    } catch (e: any) {
      toast.errorDescribed('Failed to load organization overrides', e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOverrides();
  }, [fetchOverrides]);

  const handleSearch = async () => {
    if (searchQuery.trim().length < 2) return;
    setSearchLoading(true);
    try {
      const res = await apiClient.get<{ organizations: OrgSearchResult[] }>(
        `/admin/rate-limits/organizations/search?q=${encodeURIComponent(searchQuery)}`,
      );
      setSearchResults(res.organizations || []);
    } catch {
      // non-critical
    } finally {
      setSearchLoading(false);
    }
  };

  const handleAdd = async () => {
    if (!selectedOrg || !maxRequests) return;
    setSaving(true);
    try {
      await apiClient.post('/admin/rate-limits/organizations/overrides', {
        organizationId: selectedOrg.id,
        maxRequests: parseInt(maxRequests),
        windowMs: parseInt(windowSeconds) * 1000,
        reason: reason || undefined,
      });
      toast.short(`Override added for ${selectedOrg.name}`);
      setSelectedOrg(null);
      setSearchQuery('');
      setSearchResults([]);
      setMaxRequests('');
      setReason('');
      await fetchOverrides();
    } catch (e: any) {
      toast.errorDescribed('Failed to add override', e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (orgId: string) => {
    setDeletingId(orgId);
    try {
      await apiClient.delete(`/admin/rate-limits/organizations/overrides/${orgId}`);
      setOverrides((prev) => prev.filter((o) => o.organizationId !== orgId));
      toast.short('Override removed');
    } catch (e: any) {
      toast.errorDescribed('Failed to remove override', e.message);
    } finally {
      setDeletingId(null);
    }
  };

  const columns = useMemo<ColumnDef<OrgOverride>[]>(
    () => [
      {
        accessorKey: 'organizationName',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Organization" />,
        cell: ({ row }) => (
          <span className="font-medium">{row.original.organizationName || row.original.organizationId}</span>
        ),
      },
      {
        accessorKey: 'maxRequests',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Limit" />,
        cell: ({ row }) => `${row.original.maxRequests} req`,
      },
      {
        accessorKey: 'windowMs',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Window" />,
        cell: ({ row }) => `${(row.original.windowMs / 1000).toFixed(0)}s`,
      },
      {
        accessorKey: 'reason',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Reason" />,
        cell: ({ row }) => (
          <span className="text-muted-foreground">{row.original.reason || '—'}</span>
        ),
      },
      {
        accessorKey: 'expiresAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Expires" />,
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {row.original.expiresAt ? new Date(row.original.expiresAt).toLocaleDateString() : 'Never'}
          </span>
        ),
      },
      {
        id: 'actions',
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="text-right" onClick={(event) => event.stopPropagation()}>
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={() => handleDelete(row.original.organizationId)}
              disabled={deletingId === row.original.organizationId}
            >
              {deletingId === row.original.organizationId ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
            </Button>
          </div>
        ),
      },
    ],
    [deletingId],
  );

  return (
    <div className="space-y-4">
      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle>Organization Rate Limit Overrides</CardTitle>
          <CardDescription>
            Grant specific organizations higher or lower request limits than the global default.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Add override form */}
          <div className="space-y-3 rounded-lg border p-4">
            <div className="flex gap-2">
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search organization by name…"
                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              />
              <Button variant="outline" onClick={handleSearch} disabled={searchLoading} className="gap-2">
                {searchLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                Search
              </Button>
            </div>

            {searchResults.length > 0 && !selectedOrg && (
              <div className="space-y-1">
                {searchResults.map((org) => (
                  <button
                    key={org.id}
                    onClick={() => setSelectedOrg(org)}
                    className="flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm hover:bg-accent"
                  >
                    <span className="font-medium">{org.name}</span>
                    {org.slug && <Badge variant="outline">{org.slug}</Badge>}
                  </button>
                ))}
              </div>
            )}

            {selectedOrg && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">{selectedOrg.name}</span>
                  <Button variant="ghost" size="sm" onClick={() => setSelectedOrg(null)}>
                    Change
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Max Requests</Label>
                    <Input
                      type="number"
                      value={maxRequests}
                      onChange={(e) => setMaxRequests(e.target.value)}
                      placeholder="e.g. 500"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Window (seconds)</Label>
                    <Input
                      type="number"
                      value={windowSeconds}
                      onChange={(e) => setWindowSeconds(e.target.value)}
                      placeholder="e.g. 60"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Reason (optional)</Label>
                    <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Trusted partner" />
                  </div>
                </div>
                <Button onClick={handleAdd} disabled={saving || !maxRequests} className="gap-2">
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                  Add Override
                </Button>
              </div>
            )}
          </div>

          <DataTable
            columns={columns}
            data={overrides}
            isLoading={loading}
            getRowId={(row) => row.id}
            searchPlaceholder="Search overrides…"
            getSearchText={(row) =>
              `${row.organizationName ?? ''} ${row.organizationId} ${row.reason ?? ''}`
            }
            emptyState={<span className="text-sm text-muted-foreground">No active organization overrides.</span>}
          />
        </CardContent>
      </Card>
    </div>
  );
}
