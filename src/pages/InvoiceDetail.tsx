/**
 * Invoice Detail Page
 * Displays and allows downloading of invoices
 *
 * SECURITY: Uses DOMPurify to sanitize HTML content before rendering
 * to prevent XSS attacks via malicious invoice content.
 */

import React, { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Download,
  Loader,
  Printer,
} from "lucide-react";
import DOMPurify from "dompurify";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { TerminalPageHeader } from "@/components/terminal";
import { useBreadcrumb } from "@/contexts/BreadcrumbContext";
import { apiClient } from "@/lib/api";
import { injectInvoiceTheme } from "@/lib/invoiceTheme";
import InvoiceDocument, {
  type InvoiceApiData,
} from "@/components/billing/InvoiceDocument";
import { downloadInvoicePdf } from "@/components/billing/invoiceDownload";

const BILLING_INVOICES_PATH = "/billing?tab=invoices";

interface Invoice {
  id: string;
  organizationId: string;
  invoiceNumber: string;
  htmlContent: string;
  data: InvoiceApiData;
  totalAmount: number;
  currency: string;
  createdAt: string;
  updatedAt: string;
}

const InvoiceDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { setDynamicOverride, removeDynamicOverride } = useBreadcrumb();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);

  const loadInvoice = useCallback(async () => {
    if (!id) {
      navigate(BILLING_INVOICES_PATH);
      return;
    }

    setLoading(true);
    try {
      const data = await apiClient.get<{ success: boolean; invoice: Invoice }>(`/invoices/${id}`);
      if (data.success) {
        setInvoice(data.invoice);
      }
    } catch (error) {
      console.error("Failed to load invoice:", error);
      toast.error("Failed to load invoice");
      navigate(BILLING_INVOICES_PATH);
    } finally {
      setLoading(false);
    }
  }, [id, navigate]);

  useEffect(() => {
    loadInvoice();
  }, [loadInvoice]);

  useEffect(() => {
    if (!id || !invoice?.invoiceNumber) return;
    const path = `/billing/invoice/${id}`;
    setDynamicOverride(path, `Invoice ${invoice.invoiceNumber}`);
    return () => removeDynamicOverride(path);
  }, [
    id,
    invoice?.invoiceNumber,
    setDynamicOverride,
    removeDynamicOverride,
  ]);

  const handleDownload = async () => {
    if (!id) return;

    setDownloading(true);
    try {
      const work = downloadInvoicePdf(id, invoice?.invoiceNumber || id);
      toast.promise(work, {
        loading: "Preparing invoice download…",
        success: (invoiceNumber) =>
          invoiceNumber ? `Invoice ${invoiceNumber} downloaded` : "Invoice downloaded",
        error: (e: any) => e?.message || "Failed to download invoice",
      });
      await work;
    } catch (error) {
      console.error("Download error:", error);
      // toast.promise already surfaced
    } finally {
      setDownloading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const formatDate = (value: string): string => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex min-h-[50vh] items-center justify-center">
          <div className="text-center">
            <Loader className="mx-auto mb-4 h-12 w-12 animate-spin text-foreground" />
            <p className="text-muted-foreground">Loading invoice...</p>
          </div>
        </div>
      </div>
    );
  }

  if (!invoice) {
    return (
      <div className="space-y-6">
        <TerminalPageHeader description="Invoice not found." />
        <Card className="border-l-2 border-l-primary/40">
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <p className="text-muted-foreground">Invoice not found</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(BILLING_INVOICES_PATH)}
            >
              <ArrowLeft className="size-4" />
              Back to Invoices
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header — hidden when printing */}
      <TerminalPageHeader
        description={`Issued ${formatDate(invoice.createdAt)} · ${invoice.currency} ${invoice.totalAmount}`}
        className="print:hidden"
        actions={
          <TooltipProvider>
            <div className="flex items-center gap-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={handleDownload}
                    disabled={downloading}
                    aria-label="Download invoice"
                  >
                    <Download className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {downloading ? "Downloading..." : "Download"}
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={handlePrint}
                    aria-label="Print invoice"
                  >
                    <Printer className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Print</TooltipContent>
              </Tooltip>
            </div>
          </TooltipProvider>
        }
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate(BILLING_INVOICES_PATH)}
        >
          <ArrowLeft className="size-4" />
          Back to Invoices
        </Button>
      </TerminalPageHeader>

      {/* Unified receipt card */}
      <Card className="overflow-hidden border-l-2 border-l-primary/40">
        <CardContent className="p-4 md:p-6">
          {Array.isArray(invoice.data?.items) ? (
            <InvoiceDocument
              data={invoice.data}
              invoiceNumber={invoice.invoiceNumber}
              currency={invoice.currency}
              createdAt={invoice.createdAt}
            />
          ) : (
            <div
              className="prose prose-sm dark:prose-invert max-w-none dark:[&_p]:!text-foreground dark:[&_td]:!text-foreground dark:[&_th]:!text-foreground dark:[&_h1]:!text-foreground dark:[&_h2]:!text-foreground dark:[&_h3]:!text-foreground dark:[&_.invoice-meta-label]:!text-muted-foreground dark:[&_.invoice-meta-value]:!text-foreground"
              dangerouslySetInnerHTML={{
                __html: DOMPurify.sanitize(injectInvoiceTheme(invoice.htmlContent)),
              }}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default InvoiceDetail;
