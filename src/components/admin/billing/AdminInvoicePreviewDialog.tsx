/**
 * Shared admin invoice preview modal.
 * - Wide dialog that overrides DialogContent's default sm:max-w-sm
 * - Prefers themed React InvoiceDocument when structured data exists
 * - Falls back to iframe + injectInvoiceTheme for legacy HTML-only invoices
 */

import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import InvoiceDocument, {
  type InvoiceApiData,
} from "@/components/billing/InvoiceDocument";
import { injectInvoiceTheme } from "@/lib/invoiceTheme";

export interface AdminInvoicePreview {
  id: string;
  invoiceNumber?: string;
  htmlContent?: string;
  data?: InvoiceApiData | null;
  currency?: string;
  createdAt?: string;
  totalAmount?: number;
}

interface AdminInvoicePreviewDialogProps {
  invoice: AdminInvoicePreview | null;
  onClose: () => void;
  onDownload: (invoiceId: string, invoiceNumber?: string) => void;
  downloading?: boolean;
}

export function AdminInvoicePreviewDialog({
  invoice,
  onClose,
  onDownload,
  downloading = false,
}: AdminInvoicePreviewDialogProps) {
  const open = !!invoice;
  const hasStructuredItems = Array.isArray(invoice?.data?.items);
  const currency = invoice?.currency || invoice?.data?.currency || "USD";
  const createdAt =
    invoice?.createdAt ||
    invoice?.data?.createdAt ||
    new Date().toISOString();
  const invoiceNumber = invoice?.invoiceNumber || invoice?.id || "Invoice";

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="flex h-[min(85vh,900px)] max-h-[90dvh] w-full max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl"
      >
        <DialogHeader className="shrink-0 space-y-1 border-b border-border px-4 py-3 text-left">
          <DialogTitle className="truncate pr-8">
            Invoice {invoiceNumber}
          </DialogTitle>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-auto bg-background p-4 sm:p-6">
          {!invoice ? (
            <div className="flex h-full min-h-[12rem] items-center justify-center text-muted-foreground">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
          ) : hasStructuredItems && invoice.data ? (
            <div className="border border-border bg-card p-4 sm:p-6">
              <InvoiceDocument
                data={invoice.data}
                invoiceNumber={invoiceNumber}
                currency={currency}
                createdAt={
                  typeof createdAt === "string"
                    ? createdAt
                    : new Date(createdAt).toISOString()
                }
              />
            </div>
          ) : invoice.htmlContent ? (
            <iframe
              srcDoc={injectInvoiceTheme(invoice.htmlContent)}
              className="min-h-[60vh] w-full border-0 bg-background"
              title="Invoice Preview"
            />
          ) : (
            <div className="flex h-full min-h-[12rem] items-center justify-center text-muted-foreground">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 sm:justify-end">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button
            onClick={() =>
              invoice && onDownload(invoice.id, invoice.invoiceNumber)
            }
            disabled={!invoice || downloading}
          >
            {downloading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-2 h-4 w-4" />
            )}
            Download
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default AdminInvoicePreviewDialog;
