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
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Loader2, Plus, RefreshCw } from 'lucide-react';
import {
  DataTable,
  DataTableColumnHeader,
  type FilterSidebarValues,
} from '@/components/data-table';

type DisputeStatus = 'open' | 'under_review' | 'resolved' | 'closed';

interface BillingDispute {
  id: string;
  organization_id: string;
  organization_name: string;
  transaction_id: string;
  transaction_amount: number | null;
  transaction_description: string | null;
  status: DisputeStatus;
  reason: string;
  resolution_notes: string | null;
  created_by_email: string | null;
  opened_at: string;
  resolved_at: string | null;
  created_by?: string | null;
}

const statusBadge = (status: DisputeStatus) => {
  switch (status) {
    case 'open': return <Badge variant="destructive">Open</Badge>;
    case 'under_review': return <Badge variant="secondary">Under Review</Badge>;
    case 'resolved': return <Badge className="bg-[var(--success)] hover:bg-[var(--success)]/90">Resolved</Badge>;
    case 'closed': return <Badge variant="outline">Closed</Badge>;
  }
};

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleString();
}

const EMPTY_DISPUTES: BillingDispute[] = [];
const DISPUTE_FILTERS = [
  {
    id: 'status',
    label: 'Status',
    options: [
      { value: 'open', label: 'Open' },
      { value: 'under_review', label: 'Under Review' },
      { value: 'resolved', label: 'Resolved' },
      { value: 'closed', label: 'Closed' },
    ],
  },
];

export function BillingDisputes() {
  const [disputes, setDisputes] = useState<BillingDispute[]>(EMPTY_DISPUTES);
  const [loading, setLoading] = useState(true);
  const [filterValues, setFilterValues] = useState<FilterSidebarValues>({});
  const statusFilter = filterValues.status?.[0] ?? 'all';

  const [createOpen, setCreateOpen] = useState(false);
  const [newOrgId, setNewOrgId] = useState('');
  const [newTxId, setNewTxId] = useState('');
  const [newReason, setNewReason] = useState('');
  const [creating, setCreating] = useState(false);

  const [resolveTarget, setResolveTarget] = useState<{ dispute: BillingDispute; nextStatus: DisputeStatus } | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [resolving, setResolving] = useState(false);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailDispute, setDetailDispute] = useState<BillingDispute | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const fetchDisputes = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      params.set('limit', '50');
      const data = await apiClient.get<{ disputes: BillingDispute[] }>(`/admin/billing/disputes?${params.toString()}`);
      setDisputes(data.disputes?.length ? data.disputes : EMPTY_DISPUTES);
    } catch (error) {
      console.error('Failed to fetch billing disputes:', error);
      toast.error('Failed to load disputes');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    fetchDisputes();
  }, [fetchDisputes]);

  const openDetail = async (id: string) => {
    setDetailId(id);
    setDetailLoading(true);
    setDetailDispute(null);
    try {
      const data = await apiClient.get<{ dispute: BillingDispute }>(`/admin/billing/disputes/${id}`);
      setDetailDispute(data.dispute);
    } catch (error: any) {
      console.error('Failed to fetch dispute detail:', error);
      toast.error(error?.message || 'Failed to load dispute detail');
      setDetailId(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetail = () => {
    setDetailId(null);
    setDetailDispute(null);
  };

  const handleCreate = async () => {
    if (!newOrgId || !newTxId || !newReason) {
      toast.error('Organization ID, transaction ID, and reason are all required');
      return;
    }
    setCreating(true);
    try {
      const work = apiClient.post('/admin/billing/disputes', {
        organization_id: newOrgId,
        transaction_id: newTxId,
        reason: newReason,
      });
      toast.promise(work, {
        loading: 'Opening dispute…',
        success: 'Dispute opened',
        error: (e: any) => e?.message || 'Failed to open dispute',
      });
      await work;
      setCreateOpen(false);
      setNewOrgId('');
      setNewTxId('');
      setNewReason('');
      fetchDisputes();
    } catch {
      // toast.promise already surfaced
    } finally {
      setCreating(false);
    }
  };

  const updateStatus = async (dispute: BillingDispute, status: DisputeStatus, notes?: string) => {
    const work = apiClient.put(`/admin/billing/disputes/${dispute.id}`, {
      status,
      resolution_notes: notes,
    });
    toast.promise(work, {
      loading: 'Updating dispute…',
      success: 'Dispute updated',
      error: (e: any) => e?.message || 'Failed to update dispute',
    });
    await work;
    await fetchDisputes();
    if (detailId === dispute.id) {
      try {
        const data = await apiClient.get<{ dispute: BillingDispute }>(`/admin/billing/disputes/${dispute.id}`);
        setDetailDispute(data.dispute);
      } catch {
        // list already refreshed; detail refresh is best-effort
      }
    }
  };

  const handleResolveConfirm = async () => {
    if (!resolveTarget) return;
    setResolving(true);
    try {
      await updateStatus(resolveTarget.dispute, resolveTarget.nextStatus, resolutionNotes || undefined);
      setResolveTarget(null);
      setResolutionNotes('');
    } catch {
      // toast.promise already surfaced
    } finally {
      setResolving(false);
    }
  };

  const activeDetail = detailDispute;
  const canActOnDetail =
    activeDetail &&
    (activeDetail.status === 'open' || activeDetail.status === 'under_review');

  const columns = useMemo<ColumnDef<BillingDispute>[]>(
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
        id: 'transaction',
        accessorFn: (row) => row.transaction_description || '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Transaction" />,
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span>
              {row.original.transaction_amount != null
                ? `$${Math.abs(row.original.transaction_amount).toFixed(2)}`
                : '—'}
            </span>
            <span
              className="max-w-[200px] truncate text-xs text-muted-foreground"
              title={row.original.transaction_description || ''}
            >
              {row.original.transaction_description}
            </span>
          </div>
        ),
      },
      {
        accessorKey: 'reason',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Reason" />,
        cell: ({ row }) => (
          <span className="max-w-[260px] truncate" title={row.original.reason}>
            {row.original.reason}
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => statusBadge(row.original.status),
      },
      {
        accessorKey: 'opened_at',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Opened" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-sm text-muted-foreground">
            {new Date(row.original.opened_at).toLocaleDateString()}
          </span>
        ),
      },
      {
        id: 'actions',
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const d = row.original;
          return (
            <div className="flex justify-end gap-2" onClick={(event) => event.stopPropagation()}>
              {d.status === 'open' ? (
                <Button size="sm" variant="outline" onClick={() => void updateStatus(d, 'under_review')}>
                  Under Review
                </Button>
              ) : null}
              {d.status === 'open' || d.status === 'under_review' ? (
                <>
                  <Button
                    size="sm"
                    onClick={() => setResolveTarget({ dispute: d, nextStatus: 'resolved' })}
                  >
                    Resolve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setResolveTarget({ dispute: d, nextStatus: 'closed' })}
                  >
                    Close
                  </Button>
                </>
              ) : null}
            </div>
          );
        },
      },
    ],
    [detailId],
  );

  return (
    <div className="space-y-4">
      <DataTable
        columns={columns}
        data={disputes}
        isLoading={loading}
        getRowId={(row) => row.id}
        searchPlaceholder="Search disputes…"
        getSearchText={(d) =>
          `${d.organization_name} ${d.organization_id} ${d.reason} ${d.transaction_description ?? ''} ${d.status}`
        }
        filters={DISPUTE_FILTERS}
        filterValues={filterValues}
        onFilterValuesChange={setFilterValues}
        onRowClick={(d) => void openDetail(d.id)}
        toolbar={
          <>
            <Button variant="outline" size="sm" onClick={() => fetchDisputes()}>
              <RefreshCw className="h-4 w-4" />
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Open Dispute
            </Button>
          </>
        }
        emptyState={<span className="text-sm text-muted-foreground">No disputes found</span>}
      />

      {/* Dispute Detail Dialog */}
      <Dialog open={!!detailId} onOpenChange={(open) => !open && closeDetail()}>
        <DialogContent className="max-h-[85vh] flex flex-col overflow-hidden sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Dispute Detail</DialogTitle>
            <DialogDescription>
              {detailId ? `ID: ${detailId}` : 'Billing dispute details'}
            </DialogDescription>
          </DialogHeader>
          {detailLoading || !activeDetail ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              <ScrollArea className="flex-1 max-h-[50vh] pr-3">
                <div className="grid gap-4 py-2">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs text-muted-foreground">Status</p>
                      <div className="mt-1">{statusBadge(activeDetail.status)}</div>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Opened</p>
                      <p className="text-sm">{formatDateTime(activeDetail.opened_at)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Resolved</p>
                      <p className="text-sm">{formatDateTime(activeDetail.resolved_at)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Opened by</p>
                      <p className="text-sm">{activeDetail.created_by_email || '—'}</p>
                    </div>
                  </div>

                  <div>
                    <p className="text-xs text-muted-foreground">Organization</p>
                    <p className="font-medium">{activeDetail.organization_name}</p>
                    <p className="text-xs text-muted-foreground break-all font-mono">{activeDetail.organization_id}</p>
                  </div>

                  <div>
                    <p className="text-xs text-muted-foreground">Transaction</p>
                    <p className="font-medium">
                      {activeDetail.transaction_amount != null
                        ? `$${Math.abs(activeDetail.transaction_amount).toFixed(2)}`
                        : '—'}
                    </p>
                    {activeDetail.transaction_description && (
                      <p className="text-sm text-muted-foreground">{activeDetail.transaction_description}</p>
                    )}
                    <p className="text-xs text-muted-foreground break-all font-mono">{activeDetail.transaction_id}</p>
                  </div>

                  <div>
                    <p className="text-xs text-muted-foreground">Reason</p>
                    <p className="text-sm whitespace-pre-wrap">{activeDetail.reason}</p>
                  </div>

                  <div>
                    <p className="text-xs text-muted-foreground">Resolution notes</p>
                    <p className="text-sm whitespace-pre-wrap">
                      {activeDetail.resolution_notes || '—'}
                    </p>
                  </div>
                </div>
              </ScrollArea>

              {canActOnDetail && (
                <DialogFooter className="gap-2 sm:gap-0">
                  {activeDetail.status === 'open' && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void updateStatus(activeDetail, 'under_review')}
                    >
                      Under Review
                    </Button>
                  )}
                  <Button
                    size="sm"
                    onClick={() => setResolveTarget({ dispute: activeDetail, nextStatus: 'resolved' })}
                  >
                    Resolve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setResolveTarget({ dispute: activeDetail, nextStatus: 'closed' })}
                  >
                    Close
                  </Button>
                </DialogFooter>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Open Dispute Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Open Dispute</DialogTitle>
            <DialogDescription>
              Track a chargeback/dispute against a specific transaction, independent of any refund decision.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="dispute-org-id">Organization ID</Label>
              <Input id="dispute-org-id" value={newOrgId} onChange={(e) => setNewOrgId(e.target.value)} placeholder="Organization UUID" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="dispute-tx-id">Transaction ID</Label>
              <Input id="dispute-tx-id" value={newTxId} onChange={(e) => setNewTxId(e.target.value)} placeholder="Transaction UUID" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="dispute-reason">Reason</Label>
              <Textarea id="dispute-reason" value={newReason} onChange={(e) => setNewReason(e.target.value)} rows={3} placeholder="Why was this disputed?" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={creating}>
              {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Open Dispute
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Resolve / Close Dialog */}
      <Dialog open={!!resolveTarget} onOpenChange={(open) => !open && setResolveTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{resolveTarget?.nextStatus === 'resolved' ? 'Resolve Dispute' : 'Close Dispute'}</DialogTitle>
            <DialogDescription>Add optional notes explaining the outcome.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <Textarea
              value={resolutionNotes}
              onChange={(e) => setResolutionNotes(e.target.value)}
              rows={3}
              placeholder="Resolution notes (optional)"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResolveTarget(null)}>Cancel</Button>
            <Button onClick={handleResolveConfirm} disabled={resolving}>
              {resolving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
