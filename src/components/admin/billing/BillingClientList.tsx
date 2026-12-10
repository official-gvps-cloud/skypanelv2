import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ColumnDef, RowSelectionState } from '@tanstack/react-table';
import { apiClient } from '@/lib/api';
import {
  DataTable,
  DataTableColumnHeader,
  createSelectColumn,
} from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MoreHorizontal, DollarSign, Loader2, User } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from "@/lib/toast";
import { cn } from '@/lib/utils';

interface BillingUser {
  id: string;
  name: string;
  email: string;
  balance: number;
  currency: string;
  active_services: number;
  created_at: string;
}

interface BulkAdjustResult {
  success: boolean;
  adjusted: { userId: string; transactionId: string; newBalance: number }[];
  skipped: { userId: string; reason: string }[];
}

const EMPTY_BILLING_USERS: BillingUser[] = [];
const PAGE_SIZE = 10;

export const BillingClientList: React.FC = () => {
  const navigate = useNavigate();
  const [users, setUsers] = useState<BillingUser[]>(EMPTY_BILLING_USERS);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [total, setTotal] = useState(0);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});

  // Modal State
  const [selectedUser, setSelectedUser] = useState<BillingUser | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustType, setAdjustType] = useState<'credit' | 'debit'>('credit');
  const [adjustReason, setAdjustReason] = useState('');
  const [sendEmail, setSendEmail] = useState(false);
  const [applyDiscount, setApplyDiscount] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Bulk adjustment state
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [bulkAmount, setBulkAmount] = useState('');
  const [bulkType, setBulkType] = useState<'credit' | 'debit'>('credit');
  const [bulkReason, setBulkReason] = useState('');
  const [bulkApplyDiscount, setBulkApplyDiscount] = useState(false);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiClient.get<{ users: BillingUser[]; pagination: { total: number } }>(
        `/admin/billing/users?limit=${pageSize}&offset=${page * pageSize}&search=${search}`
      );
      setUsers(data.users?.length ? data.users : EMPTY_BILLING_USERS);
      setTotal(data.pagination.total);
    } catch (error) {
      console.error('Failed to fetch users:', error);
      toast.error('Failed to load users');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search]);

  useEffect(() => {
    const debounce = setTimeout(() => {
      fetchUsers();
    }, 300);
    return () => clearTimeout(debounce);
  }, [fetchUsers]);

  const handleAdjustBalance = async () => {
    if (!selectedUser || !adjustAmount || !adjustReason) {
      toast.error('Please fill in all fields');
      return;
    }

    setSubmitting(true);
    try {
      const work = apiClient.post('/admin/billing/transactions', {
        userId: selectedUser.id,
        amount: parseFloat(adjustAmount),
        type: adjustType,
        description: adjustReason,
        sendEmail,
        applyDiscount: adjustType === 'debit' && applyDiscount,
      });
      toast.promise(work, {
        loading: 'Adjusting balance…',
        success: 'Balance adjusted',
        error: (e: any) => e?.message || 'Failed to adjust balance',
      });
      await work;
      setIsModalOpen(false);
      fetchUsers();
      
      // Reset form
      setAdjustAmount('');
      setAdjustReason('');
      setAdjustType('credit');
      setSendEmail(false);
      setApplyDiscount(false);
    } catch {
      // toast.promise already surfaced
    } finally {
      setSubmitting(false);
    }
  };

  const openAdjustModal = (user: BillingUser) => {
    setSelectedUser(user);
    setIsModalOpen(true);
  };

  const selectedIds = useMemo(
    () => Object.keys(rowSelection).filter((id) => rowSelection[id]),
    [rowSelection],
  );

  const handleBulkAdjust = async () => {
    if (selectedIds.length === 0 || !bulkAmount || !bulkReason) {
      toast.error('Select at least one client and fill in all fields');
      return;
    }

    setBulkSubmitting(true);
    try {
      const work = apiClient.post<BulkAdjustResult>('/admin/billing/transactions/bulk-adjust', {
        userIds: selectedIds,
        amount: parseFloat(bulkAmount),
        type: bulkType,
        description: bulkReason,
        applyDiscount: bulkType === 'debit' && bulkApplyDiscount,
      });
      toast.promise(work, {
        loading: `Adjusting balance for ${selectedIds.length} client(s)…`,
        success: (result) =>
          result.skipped.length > 0
            ? `Adjusted ${result.adjusted.length}, skipped ${result.skipped.length}`
            : `Adjusted ${result.adjusted.length} client(s)`,
        error: (e: any) => e?.message || 'Failed to bulk adjust balances',
      });
      await work;
      setIsBulkModalOpen(false);
      setRowSelection({});
      setBulkAmount('');
      setBulkReason('');
      setBulkType('credit');
      setBulkApplyDiscount(false);
      fetchUsers();
    } catch {
      // toast.promise already surfaced
    } finally {
      setBulkSubmitting(false);
    }
  };

  const columns = useMemo<ColumnDef<BillingUser>[]>(
    () => [
      createSelectColumn<BillingUser>(),
      {
        accessorKey: 'name',
        header: ({ column }) => <DataTableColumnHeader column={column} title="User" />,
      },
      {
        accessorKey: 'email',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Email" />,
      },
      {
        accessorKey: 'balance',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Balance" />,
        cell: ({ row }) => (
          <Badge
            variant={row.original.balance < 0 ? 'destructive' : row.original.balance < 5 ? 'secondary' : 'default'}
            className={cn(row.original.balance >= 5 && 'bg-green-600 hover:bg-green-700')}
          >
            ${row.original.balance.toFixed(6)} {row.original.currency || 'USD'}
          </Badge>
        ),
      },
      {
        accessorKey: 'active_services',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Active Services" />,
      },
      {
        accessorKey: 'created_at',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Registered" />,
        cell: ({ row }) => new Date(row.original.created_at).toLocaleDateString(),
      },
      {
        id: 'actions',
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="text-right" onClick={(event) => event.stopPropagation()}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="h-8 w-8 p-0">
                  <span className="sr-only">Open menu</span>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => openAdjustModal(row.original)}>
                  <DollarSign className="mr-2 h-4 w-4" />
                  Adjust Balance
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate(`/admin/customers/users/${row.original.id}`)}>
                  <User className="mr-2 h-4 w-4" />
                  View Profile
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ),
      },
    ],
    [navigate],
  );

  return (
    <div className="space-y-4">
      <DataTable
        columns={columns}
        data={users}
        isLoading={loading}
        getRowId={(row) => row.id}
        rowSelection={rowSelection}
        onRowSelectionChange={setRowSelection}
        searchPlaceholder="Search users..."
        searchValue={search}
        onSearchChange={(value) => {
          setSearch(value);
          setPage(0);
        }}
        searchKey="email"
        getSearchText={(user) => `${user.name} ${user.email}`}
        manualFiltering
        manualPagination
        pageCount={Math.max(1, Math.ceil(total / pageSize))}
        pagination={{ pageIndex: page, pageSize }}
        onPaginationChange={(updater) => {
          const current = { pageIndex: page, pageSize };
          const next = typeof updater === 'function' ? updater(current) : updater;
          if (next.pageSize !== pageSize) {
            setPageSize(next.pageSize);
            setPage(0);
          } else {
            setPage(next.pageIndex);
          }
        }}
        bulkActions={[
          {
            id: 'adjust',
            label: `Bulk Adjust (${selectedIds.length})`,
            onClick: () => setIsBulkModalOpen(true),
          },
        ]}
        emptyState={<span className="text-sm text-muted-foreground">No users found</span>}
      />

      {/* Adjust Balance Modal */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adjust Balance</DialogTitle>
            <DialogDescription>
              Manually add or remove funds for {selectedUser?.name}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="type" className="text-right">
                Type
              </Label>
              <Select value={adjustType} onValueChange={(v: 'credit' | 'debit') => setAdjustType(v)}>
                <SelectTrigger className="col-span-3">
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="credit">Credit (Add Funds)</SelectItem>
                  <SelectItem value="debit">Debit (Remove Funds)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="amount" className="text-right">
                Amount
              </Label>
              <Input
                id="amount"
                type="number"
                step="0.01"
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value)}
                className="col-span-3"
                placeholder="0.00"
              />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="reason" className="text-right">
                Reason
              </Label>
              <Input
                id="reason"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                className="col-span-3"
                placeholder="Reason for adjustment"
              />
            </div>
            {adjustType === 'debit' && (
              <div className="grid grid-cols-4 items-center gap-4">
                <div className="col-start-2 col-span-3 flex items-center space-x-2">
                  <Checkbox
                    id="apply-discount"
                    checked={applyDiscount}
                    onCheckedChange={(c) => setApplyDiscount(!!c)}
                  />
                  <Label htmlFor="apply-discount">
                    Apply organization discount percent
                  </Label>
                </div>
              </div>
            )}
            {/* <div className="grid grid-cols-4 items-center gap-4">
              <div className="col-start-2 col-span-3 flex items-center space-x-2">
                <Checkbox id="email" checked={sendEmail} onCheckedChange={(c) => setSendEmail(!!c)} />
                <Label htmlFor="email">Send notification email</Label>
              </div>
            </div> */}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsModalOpen(false)}>Cancel</Button>
            <Button onClick={handleAdjustBalance} disabled={submitting}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirm Adjustment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Adjust Balance Modal */}
      <Dialog open={isBulkModalOpen} onOpenChange={setIsBulkModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Bulk Adjust Balance</DialogTitle>
            <DialogDescription>
              Apply the same credit or debit to {selectedIds.length} selected client(s).
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="bulk-type" className="text-right">
                Type
              </Label>
              <Select value={bulkType} onValueChange={(v: 'credit' | 'debit') => setBulkType(v)}>
                <SelectTrigger className="col-span-3">
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="credit">Credit (Add Funds)</SelectItem>
                  <SelectItem value="debit">Debit (Remove Funds)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="bulk-amount" className="text-right">
                Amount
              </Label>
              <Input
                id="bulk-amount"
                type="number"
                step="0.01"
                value={bulkAmount}
                onChange={(e) => setBulkAmount(e.target.value)}
                className="col-span-3"
                placeholder="0.00 (applied to each client)"
              />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="bulk-reason" className="text-right">
                Reason
              </Label>
              <Input
                id="bulk-reason"
                value={bulkReason}
                onChange={(e) => setBulkReason(e.target.value)}
                className="col-span-3"
                placeholder="Reason for adjustment"
              />
            </div>
            {bulkType === 'debit' && (
              <div className="grid grid-cols-4 items-center gap-4">
                <div className="col-start-2 col-span-3 flex items-center space-x-2">
                  <Checkbox
                    id="bulk-apply-discount"
                    checked={bulkApplyDiscount}
                    onCheckedChange={(c) => setBulkApplyDiscount(!!c)}
                  />
                  <Label htmlFor="bulk-apply-discount">
                    Apply each org&apos;s discount percent
                  </Label>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsBulkModalOpen(false)}>Cancel</Button>
            <Button onClick={handleBulkAdjust} disabled={bulkSubmitting}>
              {bulkSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirm Bulk Adjustment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
