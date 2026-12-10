/**
 * Shared status → ReUI Badge variant mapping for the billing surface.
 *
 * Replaces the hand-rolled `getStatusBadgeClasses()` (raw bg-* / text-* palette
 * classes) and the inline `<span className="bg-primary/10 …">` pills that were
 * scattered across Billing.tsx. Every status now resolves to a ReUI Badge from
 * `@/components/reui/badge`, so dark/light + token themes stay consistent with
 * the rest of the app.
 */

import { Badge } from "@/components/reui/badge";

type BadgeVariant = React.ComponentProps<typeof Badge>["variant"];

/** Maps a raw status string to a ReUI badge variant. */
export function paymentStatusVariant(status: string): BadgeVariant {
  const s = status?.toLowerCase();
  switch (s) {
    case "completed":
    case "success":
    case "active":
    case "running":
    case "billed":
      return "success-light";
    case "pending":
    case "processing":
    case "draft":
      return "warning-light";
    case "failed":
    case "voided":
    case "cancelled":
    case "canceled":
      return "destructive-light";
    case "refunded":
      return "secondary";
    default:
      return "outline";
  }
}

/** Maps credit/debit (or sign of amount) to a ReUI badge variant. */
export function transactionTypeVariant(type: string): BadgeVariant {
  return type === "credit" ? "success-light" : "secondary";
}

/**
 * Maps an invoice status (billing_invoices.status: draft | issued | partial |
 * paid | cancelled | overdue) to a ReUI badge variant. Mirrors the
 * STATUS_VARIANT map in InvoiceDocument.tsx so list and detail agree.
 */
export function invoiceStatusVariant(status: string): BadgeVariant {
  const s = status?.toLowerCase();
  switch (s) {
    case "draft":
      return "warning-light";
    case "issued":
      return "primary-light";
    case "paid":
      return "success-light";
    case "partial":
      return "info-light";
    case "cancelled":
    case "overdue":
      return "destructive-light";
    default:
      return "outline";
  }
}

/** Status badge for an invoice row. Title Case label (Paid, Issued, …). */
export function invoiceStatusLabel(status: string): string {
  if (!status) return "Unknown";
  return status.charAt(0).toUpperCase() + status.slice(1).toLowerCase();
}

/** Status badge for an invoice row. Capitalizes the label. */
export function InvoiceStatusBadge({ status }: { status: string }) {
  return (
    <Badge variant={invoiceStatusVariant(status)}>
      {invoiceStatusLabel(status)}
    </Badge>
  );
}

/**
 * Human label for an invoice's type, derived from the invoice-number prefix
 * (mirrors INVOICE_TYPE_PREFIXES in api/services/invoiceService.ts:
 * INV-DAILY- / INV-HOST- / INV-TXN- / INV-SVC-; anything else — including the
 * generic INV-<ts> receipts — is "Invoice").
 */
export function invoiceTypeLabel(invoiceNumber: string): string {
  const n = (invoiceNumber ?? "").toUpperCase();
  if (n.startsWith("INV-DAILY-")) return "Daily Usage";
  if (n.startsWith("INV-HOST-")) return "Hosting";
  if (n.startsWith("INV-TXN-")) return "Transaction";
  if (n.startsWith("INV-SVC-")) return "Service";
  return "Invoice";
}

/** Type badge for an invoice row (label from the invoice-number prefix). */
export function InvoiceTypeBadge({ invoiceNumber }: { invoiceNumber: string }) {
  return <Badge variant="secondary">{invoiceTypeLabel(invoiceNumber)}</Badge>;
}

/** Status badge for a payment / charge row. Capitalizes the label. */
export function PaymentStatusBadge({ status }: { status: string }) {
  return (
    <Badge variant={paymentStatusVariant(status)}>
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </Badge>
  );
}

/** Credit/Debit badge for wallet-transaction rows. */
export function TransactionTypeBadge({ type }: { type: string }) {
  return (
    <Badge variant={transactionTypeVariant(type)}>
      {type === "credit" ? "Credit" : "Debit"}
    </Badge>
  );
}
