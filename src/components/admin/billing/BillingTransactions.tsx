import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { apiClient } from '@/lib/api';
import {
  DataTable,
  DataTableColumnHeader,
  type FilterSidebarValues,
} from '@/components/data-table';
import { Badge } from '@/components/reui/badge';
import { Button } from '@/components/ui/button';
import { Loader2, ArrowUpRight, ArrowDownLeft, RefreshCw, FileText, Undo2, Eye } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from "@/lib/toast";
import {
  AdminInvoicePreviewDialog,
  type AdminInvoicePreview,
} from './AdminInvoicePreviewDialog';
import { CreateRefundDialog, type CreateRefundDefaults } from './CreateRefundDialog';

interface Transaction {
  id: string;
  organization_id: string;
  organization_name?: string;
  amount: number;
  currency: string;
  status: string;
  payment_method: string;
  payment_provider: string;
  description: string;
  created_at: string;
  owner_id?: string;
  user_email: string;
  user_name: string;
}

const EMPTY_TRANSACTIONS: Transaction[] = [];
const TX_FILTERS = [
  {
    id: 'status',
    label: 'Status',
    options: [
      { value: 'completed', label: 'Completed' },
      { value: 'failed', label: 'Failed' },
      { value: 'refunded', label: 'Refunded' },
    ],
  },
  {
    id: 'type',
    label: 'Flow',
    options: [
      { value: 'credit', label: 'Credit (incoming)' },
      { value: 'debit', label: 'Debit (outgoing)' },
    ],
  },
];

export const BillingTransactions: React.FC = () => {

  const [transactions, setTransactions] = useState<Transaction[]>(EMPTY_TRANSACTIONS);
  const [filterValues, setFilterValues] = useState<FilterSidebarValues>({});
  const [loading, setLoading] = useState(true);
  const [invoiceLoadingId, setInvoiceLoadingId] = useState<string | null>(null);
  const [viewInvoice, setViewInvoice] = useState<AdminInvoicePreview | null>(null);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [refundDefaults, setRefundDefaults] = useState<CreateRefundDefaults | null>(null);

  const fetchTransactions = useCallback(async () => {
    setLoading(true);
    try {
      let url = `/admin/billing/transactions?limit=${pageSize}&offset=${page * pageSize}`;
      const filterStatus = filterValues.status?.[0] ?? 'all';
      const filterType = filterValues.type?.[0] ?? 'all';
      if (filterStatus !== 'all') url += `&status=${filterStatus}`;
      if (filterType !== 'all') url += `&type=${filterType}`;

      const data = await apiClient.get<{ transactions: Transaction[]; pagination: { total: number } }>(url);
      setTransactions(data.transactions?.length ? data.transactions : EMPTY_TRANSACTIONS);
      setTotal(data.pagination.total);
    } catch (error) {
      console.error('Failed to fetch transactions:', error);
      toast.error('Failed to load transactions');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, filterValues]);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions]);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed': return <Badge variant="success-light" size="sm">Completed</Badge>;
      case 'failed': return <Badge variant="destructive-light" size="sm">Failed</Badge>;
      case 'refunded': return <Badge variant="secondary" size="sm">Refunded</Badge>;
      default: return <Badge variant="outline" size="sm">{status}</Badge>;
    }
  };

  const handleViewInvoice = async (transactionId: string) => {
    setInvoiceLoadingId(transactionId);
    try {
      const work = (async () => {
        const created = await apiClient.post<{ success: boolean; invoiceId?: string; error?: string }>(
          `/admin/billing/transactions/${transactionId}/invoice`
        );

        if (!created?.success || !created.invoiceId) {
          throw new Error(created?.error || 'Failed to generate invoice');
        }

        const detail = await apiClient.get<{
          success: boolean;
          invoice?: AdminInvoicePreview & { id?: string };
        }>(`/admin/billing/invoices/${created.invoiceId}`);

        const inv = detail?.invoice;
        if (!detail?.success || !inv) {
          throw new Error('Failed to load invoice');
        }
        if (!inv.htmlContent && !Array.isArray(inv.data?.items)) {
          throw new Error('Failed to load invoice content');
        }

        return {
          id: created.invoiceId,
          invoiceNumber: inv.invoiceNumber,
          htmlContent: inv.htmlContent,
          data: inv.data,
          currency: inv.currency,
          createdAt: inv.createdAt,
          totalAmount: inv.totalAmount,
        };
      })();
      toast.promise(work, {
        loading: 'Generating invoice…',
        success: (invoice) =>
          invoice.invoiceNumber
            ? `Invoice ${invoice.invoiceNumber} ready`
            : 'Invoice ready',
        error: (e: any) => e?.message || 'Failed to view invoice',
      });
      const invoice = await work;
      setViewInvoice(invoice);
    } catch (error) {
      console.error('Failed to view invoice:', error);
      // toast.promise already surfaced
    } finally {
      setInvoiceLoadingId(null);
    }
  };

  const handleDownloadInvoice = async (invoiceId: string, invoiceNumber?: string) => {
    try {
      const apiUrl = import.meta.env.VITE_API_URL || '/api';

      const response = await fetch(`${apiUrl}/admin/billing/invoices/${invoiceId}/download`, {
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error('Download failed');
      }

      const blob = await response.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      // Sanitize filename to prevent XSS
      const safeFilename = `invoice-${invoiceNumber || invoiceId}.pdf`.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
      link.setAttribute('download', safeFilename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(downloadUrl);
    } catch (error) {
      console.error('Failed to download invoice:', error);
      toast.error('Failed to download invoice');
    }
  };

  const handleOpenRefund = (tx: Transaction) => {
    if (!tx.owner_id) {
      toast.error('Unable to determine the account owner for this transaction');
      return;
    }
    setRefundDefaults({
      organizationId: tx.organization_id,
      userId: tx.owner_id,
      amount: Math.abs(tx.amount),
      currency: tx.currency,
      reason: `Refund for transaction on ${new Date(tx.created_at).toLocaleDateString()}: ${tx.description}`,
      originalTransactionId: tx.id,
    });
  };

  const columns = useMemo<ColumnDef<Transaction>[]>(
    () => [
      {
        accessorKey: 'created_at',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Date" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-muted-foreground">
            {new Date(row.original.created_at).toLocaleString()}
          </span>
        ),
      },
      {
        id: 'user',
        accessorFn: (row) => row.user_email,
        header: ({ column }) => <DataTableColumnHeader column={column} title="User" />,
        cell: ({ row }) => (
          <div className="flex min-w-[180px] flex-col">
            <span className="font-medium">{row.original.user_name}</span>
            <span className="text-xs text-muted-foreground">{row.original.user_email}</span>
          </div>
        ),
      },
      {
        id: 'organization',
        accessorFn: (row) => row.organization_name || row.organization_id,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Organization" />,
        cell: ({ row }) => (
          <div className="flex min-w-[200px] flex-col">
            <span className="font-medium">
              {row.original.organization_name || 'Unknown organization'}
            </span>
            <span className="break-all text-xs text-muted-foreground">
              {row.original.organization_id}
            </span>
          </div>
        ),
      },
      {
        accessorKey: 'description',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Description" />,
        cell: ({ row }) => (
          <span className="block max-w-[280px] truncate" title={row.original.description}>
            {row.original.description}
          </span>
        ),
      },
      {
        accessorKey: 'amount',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Amount" />,
        cell: ({ row }) => (
          <div
            className={cn(
              'flex items-center whitespace-nowrap font-medium tabular-nums',
              row.original.amount > 0 ? 'text-success-foreground' : 'text-destructive',
            )}
          >
            {row.original.amount > 0 ? (
              <ArrowDownLeft className="mr-1 size-3" />
            ) : (
              <ArrowUpRight className="mr-1 size-3" />
            )}
            {Math.abs(row.original.amount).toFixed(6)} {row.original.currency}
          </div>
        ),
      },
      {
        id: 'method',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Method" />,
        cell: ({ row }) => (
          <span className="capitalize">
            {row.original.payment_method?.replace('_', ' ') || row.original.payment_provider}
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => getStatusBadge(row.original.status),
      },
      {
        id: 'actions',
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="flex justify-end gap-1" onClick={(event) => event.stopPropagation()}>
            <Button variant="ghost" size="sm" asChild>
              <Link
                to={`/admin/billing/transactions/${row.original.id}`}
                state={{ from: '/admin/billing', fromLabel: 'Back to Billing' }}
              >
                <Eye className="size-4" />
                View
              </Link>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => handleViewInvoice(row.original.id)}
              disabled={invoiceLoadingId === row.original.id}
            >
              {invoiceLoadingId === row.original.id ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <FileText className="size-4" />
              )}
              Invoice
            </Button>
            <Button size="sm" variant="ghost" onClick={() => handleOpenRefund(row.original)}>
              <Undo2 className="size-4" />
              Refund
            </Button>
          </div>
        ),
      },
    ],
    [invoiceLoadingId],
  );

  return (
    <div className="space-y-4">
      <DataTable
        columns={columns}
        data={transactions}
        isLoading={loading}
        getRowId={(row) => row.id}
        searchPlaceholder="Search description, user, or organization"
        getSearchText={(tx) =>
          `${tx.description} ${tx.user_name} ${tx.user_email} ${tx.organization_name ?? ''} ${tx.organization_id}`
        }
        filters={TX_FILTERS}
        filterValues={filterValues}
        onFilterValuesChange={(next) => {
          setFilterValues(next);
          setPage(0);
        }}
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
        toolbar={
          <Button variant="outline" size="sm" onClick={fetchTransactions} disabled={loading}>
            <RefreshCw className={cn("mr-2 h-4 w-4", loading && "animate-spin")} />
            Refresh
          </Button>
        }
        emptyState={<span className="text-sm text-muted-foreground">No transactions match the current filters.</span>}
      />

      <AdminInvoicePreviewDialog
        invoice={viewInvoice}
        onClose={() => setViewInvoice(null)}
        onDownload={handleDownloadInvoice}
      />

      <CreateRefundDialog
        open={!!refundDefaults}
        onOpenChange={(open) => !open && setRefundDefaults(null)}
        defaults={refundDefaults ?? undefined}
      />
    </div>
  );
};
