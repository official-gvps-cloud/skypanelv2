/**
 * "Invoices" tab on /billing — org-scoped invoice list (INV-DAILY-* usage
 * statements, INV-TXN-* / INV-HOST-* / INV-SVC-* receipts, generic INV-*).
 *
 * Server-side Select filters (status + type — both applied by GET
 * /api/invoices, so "All" is sent as "" and dropped
 * from the request; an empty-string param would 400), action bar with Refresh
 * + Export CSV, and a ReUI DataGrid over Frame. Rows click through to
 * /billing/invoice/:id; per-row PDF download reuses the shared
 * downloadInvoicePdf helper. Pagination reuses the sibling tabs'
 * hasMore-approximate-total math (the API returns no total count).
 *
 * billing_view is not guaranteed for every org member — a 403 renders a
 * dedicated access state instead of the table.
 */

import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import {
  Download,
  FileText,
  FunnelXIcon,
  Loader2,
  RefreshCw,
} from "lucide-react";

import { csvCell } from "@/lib/csv";
import {
  amountClassName,
  amountSign,
  amountTone,
  signedAmountText,
} from "@/lib/invoiceAmounts";
import { cn } from "@/lib/utils";
import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridColumnHeader } from "@/components/data-grid/data-grid-column-header";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import { Frame, FramePanel } from "@/components/shared/frame";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import Pagination from "@/components/ui/Pagination";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { InvoiceStatusBadge, InvoiceTypeBadge, invoiceTypeLabel } from "./billingStatus";
import { downloadInvoicePdf } from "./invoiceDownload";
import { toast } from "@/lib/toast";
import { formatBillingAmount, formatBillingDate } from "@/lib/formatters";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { useInvoices } from "./useBillingData";
import type { InvoiceListItem } from "@/services/paymentService";

const ITEMS_PER_PAGE = 10;
/** Stable empty list for sticky DataGrid — never allocate `data ?? []` inline. */
const EMPTY_INVOICES: InvoiceListItem[] = [];
const MONO_HEADER =
  "text-muted-foreground font-mono text-xs uppercase tracking-wide";
const MONO_BODY = "font-mono text-sm";

const STATUS_OPTIONS = [
  { value: "draft", label: "Draft" },
  { value: "issued", label: "Issued" },
  { value: "partial", label: "Partial" },
  { value: "paid", label: "Paid" },
  { value: "cancelled", label: "Cancelled" },
  { value: "overdue", label: "Overdue" },
];

const TYPE_OPTIONS = [
  { value: "daily", label: "Daily Usage" },
  { value: "hosting", label: "Hosting" },
  { value: "transaction", label: "Transaction" },
  { value: "service", label: "Service" },
  { value: "other", label: "Other" },
];

export function BillingInvoicesTab() {
  // Invoice totals are real USD amounts stored as non-negative magnitudes
  // (migration 201); netDirection says which way the invoice moved the wallet
  // — debits render signed -/red, credits +/green, neutral verbatim. Ledger
  // formatting adds the display-currency estimate when one is selected,
  // matching the sibling tabs.
  const { formatLedgerHourly } = useMoneyFormat();
  const fmt = useCallback(
    (v: number | null | undefined) => formatLedgerHourly(v ?? 0),
    [formatLedgerHourly],
  );
  const usdFmt = useCallback((v: number | null | undefined) =>
    formatBillingAmount(v ?? 0), []);
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [downloadId, setDownloadId] = useState<string | null>(null);

  const { data, isLoading, isFetching, refetch, error } = useInvoices(
    page,
    ITEMS_PER_PAGE,
    status,
    type,
  );

  const handleDownload = useCallback((inv: InvoiceListItem) => {
    setDownloadId(inv.id);
    const work = downloadInvoicePdf(inv.id, inv.invoiceNumber).finally(() =>
      setDownloadId(null),
    );
    toast.promise(work, {
      loading: "Preparing invoice download…",
      success: (invoiceNumber) => `Invoice ${invoiceNumber} downloaded`,
      error: (e: any) => e?.message || "Failed to download invoice",
    });
  }, []);

  const invoices = data?.invoices ?? EMPTY_INVOICES;
  const hasMore = data?.hasMore ?? false;
  const totalItems = hasMore
    ? page * ITEMS_PER_PAGE + 1
    : (page - 1) * ITEMS_PER_PAGE + invoices.length;

  const columns = useMemo<ColumnDef<InvoiceListItem>[]>(
    () => [
      {
        accessorKey: "invoiceNumber",
        id: "invoiceNumber",
        header: ({ column }) => (
          <DataGridColumnHeader title="Invoice #" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="flex items-center gap-2">
            <FileText className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="text-foreground">{row.original.invoiceNumber}</span>
          </span>
        ),
        meta: {
          autoSize: true,
          skeleton: <div className="h-4 w-48 rounded-sm bg-muted/60" />,
        },
      },
      {
        id: "type",
        header: ({ column }) => (
          <DataGridColumnHeader title="Type" column={column} />
        ),
        enableSorting: false,
        cell: ({ row }) => (
          <InvoiceTypeBadge invoiceNumber={row.original.invoiceNumber} />
        ),
        meta: {
          skeleton: <div className="h-5 w-24 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "status",
        id: "status",
        header: ({ column }) => (
          <DataGridColumnHeader title="Status" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => <InvoiceStatusBadge status={row.original.status} />,
        meta: {
          skeleton: <div className="h-5 w-20 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "totalAmount",
        id: "totalAmount",
        header: ({ column }) => (
          <DataGridColumnHeader title="Amount" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => {
          const inv = row.original;
          const tone = amountTone(inv.netDirection ?? "neutral", inv.totalAmount);
          return (
            <span className={cn("tabular-nums", amountClassName(tone))}>
              {signedAmountText(inv.totalAmount, tone, fmt)}
            </span>
          );
        },
        meta: {
          cellClassName: "tabular-nums",
          skeleton: <div className="h-4 w-24 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "createdAt",
        id: "createdAt",
        header: ({ column }) => (
          <DataGridColumnHeader title="Date" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {formatBillingDate(row.original.createdAt)}
          </span>
        ),
        meta: {
          skeleton: <div className="h-4 w-32 rounded-sm bg-muted/60" />,
        },
      },
      {
        id: "actions",
        header: () => (
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Actions
          </span>
        ),
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={(e) => {
                e.stopPropagation();
                navigate(`/billing/invoice/${row.original.id}`);
              }}
            >
              <FileText className="size-3.5" />
              View
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={(e) => {
                e.stopPropagation();
                handleDownload(row.original);
              }}
              disabled={downloadId === row.original.id}
            >
              {downloadId === row.original.id ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Download className="size-3.5" />
              )}
              PDF
            </Button>
          </div>
        ),
        size: 170,
        meta: {
          className: "w-44 min-w-[170px]",
          skeleton: <div className="h-7 w-36 rounded-sm bg-muted/60" />,
        },
      },
    ],
    [downloadId, fmt, handleDownload, navigate],
  );

  const table = useReactTable({
    data: invoices,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId: (inv) => inv.id,
    state: { sorting },
    onSortingChange: setSorting,
  });

  const hasAnyFilter = Boolean(status || type);

  const clearAllFilters = () => {
    setStatus("");
    setType("");
    setPage(1);
  };

  const handleExport = () => {
    // Header names double as row keys via toLowerCase().replace(/\s+/g, "")
    // (sibling-tab convention) — keep them aligned.
    const headers = ["Invoice Number", "Type", "Status", "Amount", "Date"];
    const rows = invoices.map((inv) => ({
      invoicenumber: inv.invoiceNumber,
      // Label via the shared prefix mapper so CSV matches the Type column.
      type: invoiceTypeLabel(inv.invoiceNumber),
      status: inv.status.charAt(0).toUpperCase() + inv.status.slice(1),
      amount: `${amountSign(amountTone(inv.netDirection ?? "neutral", inv.totalAmount))}${usdFmt(inv.totalAmount)} ${inv.currency}`,
      date: formatBillingDate(inv.createdAt),
    }));
    const csv = [
      headers.join(","),
      ...rows.map((r) =>
        // F-SEC-001: route every cell through csvCell() (see src/lib/csv.ts).
        headers
          .map((h) => {
            const key = h.toLowerCase().replace(/\s+/g, "");
            return csvCell((r as Record<string, unknown>)[key] ?? "");
          })
          .join(","),
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "invoices.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.short("invoices.csv downloaded");
  };

  // billing_view is not guaranteed for every org member — 403 is a distinct
  // state, not a generic failure.
  if (error && (error as any)?.status === 403) {
    return (
      <Empty className="border-0 border-solid border-l-2 border-l-primary/40 ring-1 ring-foreground/10 bg-card py-14">
        <EmptyHeader>
          <EmptyTitle>Billing access required</EmptyTitle>
          <EmptyDescription>
            Your role doesn&apos;t include billing permissions. Ask an
            organization owner to grant you billing access.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  if (error) {
    return (
      <Empty className="border-0 border-solid border-l-2 border-l-primary/40 ring-1 ring-foreground/10 bg-card py-14">
        <EmptyHeader>
          <EmptyTitle>Failed to load invoices</EmptyTitle>
          <EmptyDescription>
            {(error as any)?.message || "Something went wrong. Try again."}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            <RefreshCw className="size-4" />
            Retry
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <div className="space-y-4">
      {/* FILTERS panel — both filters are server-side (GET /api/invoices) */}
      <div className="grid grid-cols-1 gap-3 rounded-sm border border-border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,auto)] sm:items-start">
        <div className="space-y-2">
          <Label htmlFor="invoice-status">Status</Label>
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v === "__all__" ? "" : v);
              setPage(1);
            }}
          >
            <SelectTrigger id="invoice-status" className="w-full">
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All statuses</SelectItem>
              {STATUS_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="invoice-type">Type</Label>
          <Select
            value={type}
            onValueChange={(v) => {
              setType(v === "__all__" ? "" : v);
              setPage(1);
            }}
          >
            <SelectTrigger id="invoice-type" className="w-full">
              <SelectValue placeholder="All types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All types</SelectItem>
              {TYPE_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label>Actions</Label>
          <div className="flex items-center gap-2">
            {hasAnyFilter && (
              <Button variant="outline" onClick={clearAllFilters}>
                <FunnelXIcon className="size-4" />
                Clear
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-row items-center justify-between gap-3 border-b border-border pb-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">Invoices</h3>
          <p className="text-xs text-muted-foreground">
            Showing {invoices.length} of {totalItems} invoices
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <RefreshCw className={isFetching ? "size-4 animate-spin" : "size-4"} />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExport}
            disabled={invoices.length === 0}
          >
            <Download className="size-4" />
            Export CSV
          </Button>
        </div>
      </div>

      <DataGrid
        table={table}
        recordCount={totalItems}
        isLoading={isLoading}
        loadingMode="skeleton"
        onRowClick={(inv) => navigate(`/billing/invoice/${inv.id}`)}
        emptyMessage={
          <Empty className="bg-transparent py-10">
            <EmptyHeader>
              <EmptyTitle>No invoices found</EmptyTitle>
              <EmptyDescription>
                {hasAnyFilter
                  ? "No invoices match the current filters — try clearing them."
                  : "No invoices yet — daily usage statements and receipts appear here automatically."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        }
        tableLayout={{
          dense: true,
          rowBorder: true,
          headerBackground: true,
          headerSticky: true,
          width: "auto" as const,
        }}
        tableClassNames={{ header: MONO_HEADER, body: MONO_BODY }}
      >
        <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
          <FramePanel className="p-0 shadow-none">
            <DataGridScrollArea>
              <DataGridTable />
            </DataGridScrollArea>
          </FramePanel>
        </Frame>
      </DataGrid>

      {totalItems > 0 && (
        <Pagination
          currentPage={page}
          totalItems={totalItems}
          itemsPerPage={ITEMS_PER_PAGE}
          onPageChange={setPage}
          onItemsPerPageChange={() => setPage(1)}
        />
      )}
    </div>
  );
}
