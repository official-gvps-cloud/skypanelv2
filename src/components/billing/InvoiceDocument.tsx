/**
 * Invoice Document
 * Native React invoice view adapted from the @7ovr/table-3 block.
 * Renders the structured invoice payload (invoice.data) instead of the
 * server-generated HTML preview. The downloadable HTML artifact is still
 * produced server-side by api/services/invoiceService.ts.
 */

import React from "react";
import { Check } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/reui/badge";
import { Logo } from "@/components/Logo";
import { BRAND_DOMAIN, BRAND_NAME } from "@/lib/brand";
import {
  amountClassName,
  amountTone,
  lineKindOf,
  netDirectionOf,
  signedAmountText,
} from "@/lib/invoiceAmounts";
import { cn } from "@/lib/utils";
import { invoiceStatusLabel } from "./billingStatus";

export interface InvoiceLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  /**
   * Wallet direction of this line ('charge' | 'credit' | 'adjustment').
   * Absent on legacy rows — the Charge:/Credit:/Adjustment: description
   * prefix is the fallback.
   */
  kind?: string;
}

export interface InvoiceApiData {
  invoiceNumber?: string;
  userName?: string;
  userEmail?: string;
  organizationId?: string;
  items?: InvoiceLineItem[];
  subtotal?: number;
  tax?: number;
  discount?: number;
  taxRate?: number;
  total?: number;
  currency?: string;
  status?: "draft" | "issued" | "paid" | "cancelled" | "partial" | "overdue";
  createdAt?: string;
  dueDate?: string;
  walletBalanceBefore?: number | null;
  walletBalanceAfter?: number | null;
  /** Payload origin — 'daily_usage_statement' marks INV-DAILY-* invoices. */
  sourceType?: string;
  /** UTC day (YYYY-MM-DD) a daily usage statement covers. */
  statementDay?: string;
  /**
   * Net wallet impact of the invoice ('credit' | 'debit' | 'neutral') from
   * the API. Absent on legacy rows — line kinds/prefixes are the fallback.
   */
  netDirection?: string;
}

interface InvoiceDocumentProps {
  data: InvoiceApiData;
  invoiceNumber: string;
  currency: string;
  createdAt: string;
}

const STATUS_VARIANT: Record<
  NonNullable<InvoiceApiData["status"]>,
  React.ComponentProps<typeof Badge>["variant"]
> = {
  draft: "warning-light",
  issued: "primary-light",
  paid: "success-light",
  cancelled: "destructive-light",
  partial: "info-light",
  overdue: "destructive-light",
};

const STATUS_TOTAL_TEXT: Record<
  NonNullable<InvoiceApiData["status"]>,
  string
> = {
  draft: "text-warning",
  issued: "text-primary",
  paid: "text-success",
  cancelled: "text-destructive",
  partial: "text-info",
  overdue: "text-destructive",
};

const STATUS_TOTAL_BG: Record<
  NonNullable<InvoiceApiData["status"]>,
  string
> = {
  draft: "bg-warning/10",
  issued: "bg-primary/10",
  paid: "bg-success/10",
  cancelled: "bg-destructive/10",
  partial: "bg-info/10",
  overdue: "bg-destructive/10",
};

/** Responsive summary label spanning the first 3 of 4 columns. */
function SummaryLabel({
  children,
  className = "",
}: {
  children: string;
  className?: string;
}) {
  return (
    <TableCell colSpan={3} className={cn("px-3 py-2.5", className)}>
      {children}
    </TableCell>
  );
}

const InvoiceDocument: React.FC<InvoiceDocumentProps> = ({
  data,
  invoiceNumber,
  currency,
  createdAt,
}) => {
  const items = Array.isArray(data.items) ? data.items : [];
  const status = data.status ?? "issued";
  const fmt = (n: number) => `${currency} $${n.toFixed(6)}`;
  const issuedDate = new Date(data.createdAt ?? createdAt).toLocaleDateString(
    "en-US",
    { year: "numeric", month: "long", day: "numeric" },
  );
  const billedEmail = data.userEmail?.trim() || null;
  const billedName = data.userName?.trim() || "Account holder";

  const subtotal =
    data.subtotal ?? items.reduce((sum, item) => sum + item.amount, 0);
  const tax = data.tax ?? 0;
  const discount = data.discount ?? 0;
  const total = data.total ?? subtotal - discount + tax;

  const totalTextClass = STATUS_TOTAL_TEXT[status] ?? "text-primary";
  const totalBgClass = STATUS_TOTAL_BG[status] ?? "bg-primary/10";
  // Wallet-direction coloring wins over status coloring for amounts — a
  // deduction renders -/red, an addition +/green; a neutral net (zero or
  // unknown) keeps the status-based color.
  const direction = netDirectionOf(items, data.netDirection);
  const totalTone = amountTone(direction, total);
  const directionalTextClass =
    totalTone === "neutral" ? totalTextClass : amountClassName(totalTone);

  return (
    <div className="w-full">
      {/* Brand header */}
      <div className="flex items-start justify-between gap-4 border-b border-border pb-5">
        <div className="flex items-center gap-2.5">
          <Logo size="md" className="text-foreground" />
          <div className="flex flex-col gap-0.5">
            <span className="text-base font-semibold text-foreground">
              {BRAND_NAME}
            </span>
            <span className="text-xs text-muted-foreground">{BRAND_DOMAIN}</span>
          </div>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <span className="block">Issued</span>
          <span className="block font-medium text-foreground">{issuedDate}</span>
        </div>
      </div>

      {/* Status + title + big total */}
      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <Badge variant={STATUS_VARIANT[status] ?? "outline"}>
            {status === "paid" ? (
              <Check className="size-3" aria-hidden="true" />
            ) : null}
            {invoiceStatusLabel(status)}
          </Badge>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            {invoiceNumber}
          </h1>
          <p className="text-sm text-muted-foreground">
            Issued on {issuedDate}.
            {data.sourceType === "daily_usage_statement" && data.statementDay ? (
              <> Daily usage statement for {data.statementDay} (UTC).</>
            ) : null}
            {billedEmail ? (
              <>
                {" "}
                Billed to{" "}
                <span className="font-medium text-foreground">{billedEmail}</span>
              </>
            ) : (
              <>
                {" "}
                Billed to{" "}
                <span className="font-medium text-foreground">{billedName}</span>
              </>
            )}
          </p>
        </div>
        <div className="shrink-0 text-left sm:text-right">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Total
          </span>
          <span
            className={cn(
              "mt-0.5 block text-2xl font-semibold tabular-nums",
              directionalTextClass,
            )}
          >
            {signedAmountText(total, totalTone, fmt)}
          </span>
        </div>
      </div>

      {/* Line items */}
      <div className="mt-6 overflow-hidden rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="px-3 py-2.5">Description</TableHead>
              <TableHead className="px-3 py-2.5 text-right">Quantity</TableHead>
              <TableHead className="px-3 py-2.5 text-right">Unit Price</TableHead>
              <TableHead className="px-3 py-2.5 text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item, idx) => {
              const tone = amountTone(lineKindOf(item), item.amount);
              return (
                <TableRow key={`${item.description}-${idx}`}>
                  <TableCell className="px-3 py-2.5 font-medium">
                    {item.description}
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-right text-muted-foreground tabular-nums">
                    {item.quantity}
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-right text-muted-foreground tabular-nums">
                    {fmt(item.unitPrice)}
                  </TableCell>
                  <TableCell
                    className={cn(
                      "px-3 py-2.5 text-right font-medium tabular-nums",
                      amountClassName(tone),
                    )}
                  >
                    {signedAmountText(item.amount, tone, fmt)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
          <TableFooter className="bg-muted/50">
            <TableRow className="border-0 hover:bg-transparent">
              <SummaryLabel className="text-muted-foreground">
                Subtotal
              </SummaryLabel>
              <TableCell
                className={cn(
                  "px-3 py-2.5 text-right tabular-nums",
                  amountClassName(totalTone),
                )}
              >
                {signedAmountText(subtotal, totalTone, fmt)}
              </TableCell>
            </TableRow>
            {discount > 0 && (
              <TableRow className="border-0 hover:bg-transparent">
                <SummaryLabel className="text-muted-foreground">
                  Discount
                </SummaryLabel>
                <TableCell className="px-3 py-2.5 text-right tabular-nums">
                  −{fmt(discount)}
                </TableCell>
              </TableRow>
            )}
            {tax > 0 && (
              <TableRow className="border-0 hover:bg-transparent">
                <SummaryLabel className="text-muted-foreground">
                  Tax
                </SummaryLabel>
                <TableCell className="px-3 py-2.5 text-right tabular-nums">
                  {fmt(tax)}
                </TableCell>
              </TableRow>
            )}
            <TableRow className={cn("border-0 hover:bg-transparent", totalBgClass)}>
              <SummaryLabel className={cn("font-semibold", directionalTextClass)}>
                Total
              </SummaryLabel>
              <TableCell
                className={cn(
                  "px-3 py-2.5 text-right font-semibold tabular-nums",
                  directionalTextClass,
                )}
              >
                {signedAmountText(total, totalTone, fmt)}
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>

      {/* Wallet balance strip */}
      {(data.walletBalanceBefore != null || data.walletBalanceAfter != null) && (
        <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-sm text-muted-foreground">
          <span>Wallet balance</span>
          {data.walletBalanceBefore != null && (
            <span className="font-mono text-foreground tabular-nums">
              {fmt(data.walletBalanceBefore)}
            </span>
          )}
          {data.walletBalanceBefore != null &&
            data.walletBalanceAfter != null && <span aria-hidden="true">→</span>}
          {data.walletBalanceAfter != null && (
            <span className="font-mono text-foreground tabular-nums">
              {fmt(data.walletBalanceAfter)}
            </span>
          )}
        </div>
      )}

      {/* Billed to / Payment / Invoice */}
      <div className="mt-6 grid grid-cols-1 gap-4 border-t border-border pt-6 sm:grid-cols-3">
        <div className="space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Billed to
          </p>
          <p className="text-sm font-medium text-foreground">{billedName}</p>
          {billedEmail ? (
            <p className="text-sm text-muted-foreground">{billedEmail}</p>
          ) : null}
          {data.organizationId ? (
            <p className="font-mono text-xs text-muted-foreground">
              Org {data.organizationId}
            </p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Payment
          </p>
          <p className="text-sm font-medium text-foreground">Wallet</p>
          <p className="text-sm capitalize text-muted-foreground">{status}</p>
          <p className="text-sm text-muted-foreground">{currency}</p>
        </div>
        <div className="space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Invoice
          </p>
          <p className="font-mono text-sm font-medium text-foreground">
            {invoiceNumber}
          </p>
          <p className="text-sm text-muted-foreground">{issuedDate}</p>
        </div>
      </div>

      <p className="mt-6 text-xs text-muted-foreground">
        Thank you for your business with {BRAND_NAME}.
      </p>
    </div>
  );
};

export default InvoiceDocument;
