import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { apiClient } from '@/lib/api';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  DataTable,
  DataTableColumnHeader,
} from '@/components/data-table';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { AlertCircle, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';

interface DunningOrganization {
  organization_id: string;
  organization_name: string;
  status: string;
  owner_id: string | null;
  owner_name: string | null;
  owner_email: string | null;
  balance: number;
  active_services: number;
}

const EMPTY_DUNNING: DunningOrganization[] = [];

/**
 * Dunning / overdue dashboard - a filtered view over organizations with a low
 * wallet balance, with a direct "suspend this org" action.
 * The suspend action calls PUT /admin/organizations/:id with
 * { status: 'suspended', status_reason }, the same status-transition route
 * the Organizations section owns (migration 094).
 */
export function BillingDunning() {
  const [organizations, setOrganizations] = useState<DunningOrganization[]>(EMPTY_DUNNING);
  const [loading, setLoading] = useState(true);
  const [threshold, setThreshold] = useState('5');
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const limit = 20;

  const [suspendTarget, setSuspendTarget] = useState<DunningOrganization | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [suspending, setSuspending] = useState(false);

  const fetchDunning = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('threshold', threshold || '5');
      params.set('limit', String(limit));
      params.set('offset', String(page * limit));
      const data = await apiClient.get<{ organizations: DunningOrganization[]; pagination: { total: number } }>(
        `/admin/billing/dunning?${params.toString()}`
      );
      setOrganizations(data.organizations?.length ? data.organizations : EMPTY_DUNNING);
      setTotal(data.pagination.total);
    } catch (error) {
      console.error('Failed to fetch dunning list:', error);
      toast.error('Failed to load overdue organizations');
    } finally {
      setLoading(false);
    }
  }, [threshold, page]);

  useEffect(() => {
    fetchDunning();
  }, [fetchDunning]);

  const handleSuspend = async () => {
    if (!suspendTarget) return;
    setSuspending(true);
    try {
      const work = apiClient.put(`/admin/organizations/${suspendTarget.organization_id}`, {
        status: 'suspended',
        status_reason: suspendReason || 'Suspended for overdue balance',
      });
      toast.promise(work, {
        loading: 'Suspending organization…',
        success: `${suspendTarget.organization_name} suspended`,
        error: (e: any) => e?.message || 'Failed to suspend organization',
      });
      await work;
      setSuspendTarget(null);
      setSuspendReason('');
      fetchDunning();
    } catch {
      // toast.promise already surfaced
    } finally {
      setSuspending(false);
    }
  };

  const columns = useMemo<ColumnDef<DunningOrganization>[]>(
    () => [
      {
        accessorKey: 'organization_name',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Organization" />,
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span className="font-medium">{row.original.organization_name}</span>
            <span className="break-all text-xs text-muted-foreground">{row.original.organization_id}</span>
          </div>
        ),
      },
      {
        id: 'owner',
        accessorFn: (row) => row.owner_name || row.owner_email || '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Owner" />,
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span>{row.original.owner_name || '—'}</span>
            <span className="text-xs text-muted-foreground">{row.original.owner_email}</span>
          </div>
        ),
      },
      {
        accessorKey: 'balance',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Balance" />,
        cell: ({ row }) => (
          <Badge variant={row.original.balance < 0 ? 'destructive' : 'secondary'} className="flex w-fit items-center gap-1">
            <AlertCircle className="h-3 w-3" />${row.original.balance.toFixed(2)}
          </Badge>
        ),
      },
      {
        accessorKey: 'active_services',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Active Services" />,
      },
      {
        accessorKey: 'status',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => (
          <Badge variant={row.original.status === 'active' ? 'outline' : 'destructive'} className="capitalize">
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: 'actions',
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="text-right" onClick={(event) => event.stopPropagation()}>
            <Button
              size="sm"
              variant="destructive"
              disabled={row.original.status === 'suspended' || row.original.status === 'banned'}
              onClick={() => setSuspendTarget(row.original)}
            >
              <ShieldAlert className="mr-2 h-4 w-4" />
              Suspend
            </Button>
          </div>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-4">
      <DataTable
        columns={columns}
        data={organizations}
        isLoading={loading}
        getRowId={(row) => row.organization_id}
        searchPlaceholder="Search overdue organizations…"
        getSearchText={(org) =>
          `${org.organization_name} ${org.organization_id} ${org.owner_name ?? ''} ${org.owner_email ?? ''} ${org.status}`
        }
        toolbar={
          <div className="flex items-center gap-2">
            <Label htmlFor="dunning-threshold" className="whitespace-nowrap text-sm text-muted-foreground">
              Balance below
            </Label>
            <Input
              id="dunning-threshold"
              type="number"
              step="0.01"
              value={threshold}
              onChange={(e) => { setThreshold(e.target.value); setPage(0); }}
              className="w-28"
            />
            <Button variant="outline" size="sm" onClick={() => fetchDunning()} disabled={loading}>
              <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
            </Button>
          </div>
        }
        enableSearch
        manualPagination
        pageCount={Math.max(1, Math.ceil(total / limit))}
        pagination={{ pageIndex: page, pageSize: limit }}
        onPaginationChange={(updater) => {
          const current = { pageIndex: page, pageSize: limit };
          const next = typeof updater === 'function' ? updater(current) : updater;
          setPage(next.pageIndex);
        }}
        emptyState={<span className="text-sm text-muted-foreground">No organizations below this threshold</span>}
      />

      <Dialog open={!!suspendTarget} onOpenChange={(open) => !open && setSuspendTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Suspend Organization</DialogTitle>
            <DialogDescription>
              Suspend {suspendTarget?.organization_name} for its overdue balance. This blocks further usage until
              reactivated.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <Textarea
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              rows={3}
              placeholder="Reason (shown to the organization)"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSuspendTarget(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handleSuspend} disabled={suspending}>
              {suspending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Suspend
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
