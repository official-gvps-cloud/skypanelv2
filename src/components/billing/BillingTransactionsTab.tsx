/**
 * "Wallet Transactions" tab on /billing — full ledger as a ReUI DataGrid,
 * plus a status filter that also surfaces raw payment attempts.
 *
 * "Settled (ledger)" is the default view: completed + refunded wallet rows
 * with running balance (GET /payments/wallet/transactions). The other filter
 * values switch to the provider-side view (GET /payments/history) so failed /
 * cancelled attempts and the provider column — the data formerly shown on the
 * separate "Payment History" tab — live here instead.
 *
 * Rows are clickable → /billing/transaction/:id; in ledger view the inline
 * Invoice button generates + navigates (with stopPropagation so it doesn't
 * trigger the row).
 */

import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { Download, FileText, Loader2, RefreshCw } from "lucide-react";

import { csvCell } from "@/lib/csv";
import { amountClassName, amountSign } from "@/lib/invoiceAmounts";
import { cn } from "@/lib/utils";
import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridColumnHeader } from "@/components/data-grid/data-grid-column-header";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import { Frame, FramePanel } from "@/components/shared/frame";
import { Button } from "@/components/ui/button";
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
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { PaymentStatusBadge, TransactionTypeBadge } from "./billingStatus";
import { toast } from "@/lib/toast";
import { formatBillingAmount, formatBillingDate } from "@/lib/formatters";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import {
  useWalletTransactions,
  usePaymentHistory,
  useCreateInvoiceFromTransaction,
} from "./useBillingData";
import type {
  PaymentHistory,
  WalletTransaction,
} from "@/services/paymentService";

const ITEMS_PER_PAGE = 10;
const MONO_HEADER =
  "text-muted-foreground font-mono text-xs uppercase tracking-wide";
const MONO_BODY = "font-mono text-sm";

/**
 * Which slice of payment_transactions this tab shows. "settled" is the wallet
 * ledger view; every other value is a provider-side attempts view served by
 * GET /payments/history ("" status = all attempts).
 */
type TransactionView =
  | "settled"
  | "all"
  | "completed"
  | "failed"
  | "cancelled"
  | "refunded";

const VIEW_OPTIONS: Array<{ value: TransactionView; label: string }> = [
  { value: "settled", label: "Settled (ledger)" },
  { value: "all", label: "All attempts" },
  { value: "completed", label: "Completed" },
  { value: "failed", label: "Failed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "refunded", label: "Refunded" },
];

type TransactionRow = WalletTransaction | PaymentHistory;

const capitalize = (s: string) =>
  s.charAt(0).toUpperCase() + s.slice(1);

export function BillingTransactionsTab() {
  const { formatLedgerHourly } = useMoneyFormat();
  const fmt = (v: number | null | undefined) =>
    formatLedgerHourly(v ?? 0, { absolute: true });
  const usdFmt = (v: number | null | undefined) =>
    formatBillingAmount(v ?? 0, { absolute: true });
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [invoiceLoadingId, setInvoiceLoadingId] = useState<string | null>(null);
  const [view, setView] = useState<TransactionView>("settled");

  const isSettled = view === "settled";
  const historyStatus = isSettled || view === "all" ? "" : view;

  // Only the active view's query runs (enabled flag); both stay cached by
  // TanStack so flipping the filter back is instant.
  const walletQuery = useWalletTransactions(page, ITEMS_PER_PAGE, isSettled);
  const historyQuery = usePaymentHistory(
    page,
    ITEMS_PER_PAGE,
    historyStatus,
    !isSettled,
  );
  const invoiceMutation = useCreateInvoiceFromTransaction();

  const transactions = walletQuery.data?.transactions ?? [];
  const payments = historyQuery.data?.payments ?? [];
  const tableData: TransactionRow[] = isSettled ? transactions : payments;
  const hasMore = isSettled
    ? (walletQuery.data?.hasMore ?? false)
    : (historyQuery.data?.hasMore ?? false);
  const isLoading = isSettled ? walletQuery.isLoading : historyQuery.isLoading;
  const isFetching = isSettled
    ? walletQuery.isFetching
    : historyQuery.isFetching;
  const refetch = isSettled ? walletQuery.refetch : historyQuery.refetch;

  const totalItems = hasMore
    ? page * ITEMS_PER_PAGE + 1
    : (page - 1) * ITEMS_PER_PAGE + tableData.length;

  const handleViewChange = (next: string) => {
    setView(next as TransactionView);
    setPage(1);
    // Column ids differ per view — drop any sort on a now-hidden column.
    setSorting([]);
  };

  const handleViewInvoice = async (transactionId: string) => {
    setInvoiceLoadingId(transactionId);
    try {
      const result = await invoiceMutation.mutateAsync(transactionId);
      navigate(`/billing/invoice/${result.invoiceId}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to generate invoice";
      toast.critical(msg);
    } finally {
      setInvoiceLoadingId(null);
    }
  };

  const ledgerColumns = useMemo<ColumnDef<TransactionRow>[]>(
    () => [
      {
        accessorKey: "description",
        id: "description",
        header: ({ column }) => (
          <DataGridColumnHeader title="Description" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-foreground">{row.original.description}</span>
        ),
        meta: {
          autoSize: true,
          skeleton: <div className="h-4 w-40 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "type",
        id: "type",
        header: ({ column }) => (
          <DataGridColumnHeader title="Type" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) =>
          "type" in row.original ? (
            <TransactionTypeBadge type={row.original.type} />
          ) : null,
        meta: {
          skeleton: <div className="h-5 w-16 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "amount",
        id: "amount",
        header: ({ column }) => (
          <DataGridColumnHeader title="Amount" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => {
          const t = row.original as WalletTransaction;
          const tone = t.type === "credit" ? "credit" : "charge";
          return (
            <span
              className={cn("tabular-nums", amountClassName(tone))}
            >
              {amountSign(tone)}
              {fmt(t.amount)}
            </span>
          );
        },
        meta: {
          cellClassName: "tabular-nums",
          skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60" />,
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
        accessorKey: "balanceAfter",
        id: "balanceAfter",
        header: ({ column }) => (
          <DataGridColumnHeader title="Balance After" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => {
          const t = row.original as WalletTransaction;
          return (
            <span className="tabular-nums text-muted-foreground">
              {fmt(t.balanceAfter)}
            </span>
          );
        },
        meta: {
          cellClassName: "tabular-nums",
          skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60" />,
        },
      },
      {
        id: "invoice",
        header: () => (
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Invoice
          </span>
        ),
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => (
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={(e) => {
              e.stopPropagation();
              void handleViewInvoice(row.original.id);
            }}
            disabled={invoiceLoadingId === row.original.id}
          >
            {invoiceLoadingId === row.original.id ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <FileText className="size-3.5" />
            )}
            Invoice
          </Button>
        ),
        size: 110,
        meta: {
          className: "w-28 min-w-[110px]",
          skeleton: <div className="h-7 w-20 rounded-sm bg-muted/60" />,
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [invoiceLoadingId, fmt],
  );

  const attemptsColumns = useMemo<ColumnDef<TransactionRow>[]>(
    () => [
      {
        accessorKey: "description",
        id: "description",
        header: ({ column }) => (
          <DataGridColumnHeader title="Description" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-foreground">{row.original.description}</span>
        ),
        meta: {
          autoSize: true,
          skeleton: <div className="h-4 w-40 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "amount",
        id: "amount",
        header: ({ column }) => (
          <DataGridColumnHeader title="Amount" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground">
            {fmt(row.original.amount)}
          </span>
        ),
        meta: {
          cellClassName: "tabular-nums",
          skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "status",
        id: "status",
        header: ({ column }) => (
          <DataGridColumnHeader title="Status" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) =>
          "status" in row.original ? (
            <PaymentStatusBadge status={row.original.status} />
          ) : null,
        meta: {
          skeleton: <div className="h-5 w-20 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "provider",
        id: "provider",
        header: ({ column }) => (
          <DataGridColumnHeader title="Provider" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) =>
          "provider" in row.original ? (
            <span className="text-muted-foreground">
              {row.original.provider === "payram"
                ? "Crypto"
                : capitalize(row.original.provider)}
            </span>
          ) : null,
        meta: {
          skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60" />,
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
    ],
    [fmt],
  );

  const columns = isSettled ? ledgerColumns : attemptsColumns;

  const table = useReactTable({
    data: tableData,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId: (t) => t.id,
    state: { sorting },
    onSortingChange: setSorting,
  });

  const handleExport = () => {
    if (isSettled) {
      const headers = ["Description", "Type", "Amount", "Date", "Balance After"];
      const rows = transactions.map((t) => ({
        description: t.description,
        type: t.type === "credit" ? "Credit" : "Debit",
        amount: `${t.type === "credit" ? "+" : "-"}${usdFmt(t.amount)}`,
        date: formatBillingDate(t.createdAt),
        balanceafter: usdFmt(t.balanceAfter),
      }));
      const csv = [
        headers.join(","),
        ...rows.map((r) =>
          // F-SEC-001: route every cell through csvCell() to neutralize
          // formula-injection prefixes (= + - @ \t \r).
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
      a.download = "wallet-transactions.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.short("wallet-transactions.csv downloaded");
      return;
    }

    const headers = ["Description", "Amount", "Status", "Provider", "Date"];
    const rows = payments.map((p) => ({
      description: p.description,
      amount: `${usdFmt(p.amount)} ${p.currency}`,
      status: capitalize(p.status),
      provider: p.provider === "payram" ? "Crypto" : capitalize(p.provider),
      date: formatBillingDate(p.createdAt),
    }));
    const csv = [
      headers.join(","),
      ...rows.map((r) =>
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
    a.download = "payment-attempts.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.short("payment-attempts.csv downloaded");
  };

  const subtitle = isSettled
    ? "Full ledger of wallet credits and debits."
    : "Provider payment attempts — includes failed and cancelled.";

  return (
    <div className="space-y-4">
      <div className="flex flex-row items-center justify-between gap-3 border-b border-border pb-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">Wallet Transactions</h3>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={view} onValueChange={handleViewChange}>
            <SelectTrigger size="sm" className="w-[180px]">
              <SelectValue placeholder="View" />
            </SelectTrigger>
            <SelectContent>
              {VIEW_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw className={isFetching ? "size-4 animate-spin" : "size-4"} />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExport}
            disabled={tableData.length === 0}
          >
            <Download className="size-4" />
            Export
          </Button>
        </div>
      </div>

      <DataGrid
        table={table}
        recordCount={totalItems}
        isLoading={isLoading}
        loadingMode="skeleton"
        onRowClick={(t) => navigate(`/billing/transaction/${t.id}`)}
        emptyMessage={
          <Empty className="bg-transparent py-10">
            <EmptyHeader>
              <EmptyTitle>
                {isSettled ? "No transactions yet" : "No payment attempts"}
              </EmptyTitle>
              <EmptyDescription>
                {isSettled
                  ? "Wallet activity will appear here once you add funds or incur usage."
                  : "No payments match this status — try another filter."}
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
