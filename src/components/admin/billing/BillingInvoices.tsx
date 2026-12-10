import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { apiClient } from '@/lib/api';
import {
  DataTable,
  DataTableColumnHeader,
} from '@/components/data-table';
import { Badge } from '@/components/reui/badge';
import { Button } from '@/components/ui/button';
import { Download, FileText, Eye, Pencil } from 'lucide-react';
import { toast } from "@/lib/toast";
import {
  AdminInvoicePreviewDialog,
  type AdminInvoicePreview,
} from './AdminInvoicePreviewDialog';
import type { InvoiceApiData } from '@/components/billing/InvoiceDocument';

interface Invoice {
  id: string;
  organizationId: string;
  organizationName?: string;
  invoiceNumber: string;
  totalAmount: number;
  currency: string;
  createdAt: string;
  dueDate?: string | null;
  status?: string;
  amountPaid?: number;
  htmlContent?: string;
  data?: InvoiceApiData | null;
}

const EMPTY_INVOICES: Invoice[] = [];

export const BillingInvoices: React.FC = () => {
  const navigate = useNavigate();
  const [invoices, setInvoices] = useState<Invoice[]>(EMPTY_INVOICES);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [viewInvoice, setViewInvoice] = useState<AdminInvoicePreview | null>(null);
  const [search, setSearch] = useState('');

  const fetchInvoices = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiClient.get<{ invoices: Invoice[]; pagination?: { total?: number } }>(
        `/admin/billing/invoices?limit=${pageSize}&offset=${page * pageSize}`
      );
      setInvoices(data.invoices?.length ? data.invoices : EMPTY_INVOICES);
      setTotal(data.pagination?.total ?? data.invoices?.length ?? 0);
    } catch (error) {
      console.error('Failed to fetch invoices:', error);
      toast.error('Failed to load invoices');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize]);

  useEffect(() => {
    fetchInvoices();
  }, [fetchInvoices]);

  const handleDownload = async (id: string, number: string) => {
    try {
      const apiUrl = import.meta.env.VITE_API_URL || '/api';

      const response = await fetch(`${apiUrl}/admin/billing/invoices/${id}/download`, {
        credentials: 'include',
      });

      if (!response.ok) throw new Error('Download failed');

      const blob = await response.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      const safeFilename = `invoice-${number}.pdf`.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
      link.setAttribute('download', safeFilename);

      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      toast.error('Failed to download invoice');
    }
  };

  const handleView = async (invoice: Invoice) => {
    try {
      const data = await apiClient.get<{ invoice: Invoice }>(`/admin/billing/invoices/${invoice.id}`);
      const inv = data.invoice;
      setViewInvoice({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        htmlContent: inv.htmlContent,
        data: inv.data,
        currency: inv.currency,
        createdAt: inv.createdAt,
        totalAmount: inv.totalAmount,
      });
    } catch {
      toast.error('Failed to load invoice details');
    }
  };

  const columns = useMemo<ColumnDef<Invoice>[]>(
    () => [
      {
        accessorKey: 'invoiceNumber',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Invoice #" />,
        cell: ({ row }) => (
          <div className="flex items-center gap-2 font-medium">
            <FileText className="size-4 text-muted-foreground" />
            {row.original.invoiceNumber}
          </div>
        ),
      },
      {
        accessorKey: 'organizationName',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Organization" />,
        cell: ({ row }) => (
          <div className="flex min-w-[220px] flex-col">
            <span className="font-medium">
              {row.original.organizationName || 'Unknown organization'}
            </span>
            <span className="break-all text-xs text-muted-foreground">
              {row.original.organizationId}
            </span>
          </div>
        ),
      },
      {
        accessorKey: 'createdAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Date" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-sm text-muted-foreground">
            {new Date(row.original.createdAt).toLocaleDateString()}
          </span>
        ),
      },
      {
        accessorKey: 'dueDate',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Due" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-sm text-muted-foreground">
            {row.original.dueDate
              ? new Date(row.original.dueDate).toLocaleDateString()
              : '—'}
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => (
          <Badge variant="secondary" className="capitalize">
            {row.original.status || 'paid'}
          </Badge>
        ),
      },
      {
        accessorKey: 'totalAmount',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Amount" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-medium tabular-nums">
            {row.original.totalAmount.toFixed(6)} {row.original.currency}
          </span>
        ),
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end gap-1" onClick={(event) => event.stopPropagation()}>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate(`/admin/billing/invoices/${row.original.id}`)}
            >
              <Pencil className="size-4" />
              Edit
            </Button>
            <Button variant="ghost" size="sm" onClick={() => handleView(row.original)}>
              <Eye className="size-4" />
              View
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => handleDownload(row.original.id, row.original.invoiceNumber)}
            >
              <Download className="size-4" />
              Download
            </Button>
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
        data={invoices}
        isLoading={loading}
        getRowId={(row) => row.id}
        searchPlaceholder="Search invoices…"
        searchValue={search}
        onSearchChange={setSearch}
        getSearchText={(invoice) =>
          `${invoice.invoiceNumber} ${invoice.organizationName ?? ""} ${invoice.organizationId}`
        }
        toolbar={
          <Badge variant="secondary" size="sm" className="tabular-nums">
            {invoices.length} on page
          </Badge>
        }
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
        emptyState={<span className="text-sm text-muted-foreground">Generated organization invoices will appear here.</span>}
      />

      <AdminInvoicePreviewDialog
        invoice={viewInvoice}
        onClose={() => setViewInvoice(null)}
        onDownload={handleDownload}
      />
    </div>
  );
};
