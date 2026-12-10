/**
 * Transaction Detail Page — /billing/transaction/:id
 *
 * Redesigned to match the /dashboard + /billing panel system:
 *   - TerminalPageHeader instead of inline back/forward buttons
 *   - shadcn Card + CardContent instead of raw div container
 *   - ReUI Badge for status (replaces hardcoded bg-green/red/gray palette)
 *   - shadcn Button instead of raw <button>
 *
 * All business logic (invoice generation, download flow, auth-token check,
 * from-path navigation) is preserved 1:1 from the previous implementation.
 */

import { useEffect, useState } from "react";
import { ArrowLeft, Download, Loader2, AlertCircle } from "lucide-react";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { paymentService, type PaymentTransactionDetail } from "../services/paymentService";
import { toast } from "@/lib/toast";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { IconStack } from "@/components/shared/icon-stack";
import { TerminalPageHeader } from "@/components/terminal";
import { TransactionDetailCard } from "@/components/billing/TransactionDetailCard";

const TransactionDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const fromPath =
    typeof location.state?.from === "string" &&
    location.state.from.startsWith("/") &&
    !location.state.from.startsWith("//")
      ? location.state.from
      : "/billing";
  const fromLabel = location.state?.fromLabel || "Back to Billing";
  const { user } = useAuth();
  const [transaction, setTransaction] = useState<PaymentTransactionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) {
      setError("Missing transaction ID.");
      setLoading(false);
      return;
    }

    let isMounted = true;

    const fetchTransaction = async () => {
      try {
        const result = await paymentService.getTransactionById(id);
        if (!isMounted) return;

        if (result.success && result.transaction) {
          setTransaction(result.transaction);
          setError(null);
        } else {
          setError(result.error || "Failed to load transaction details.");
        }
      } catch (err) {
        console.error("Load transaction detail error:", err);
        if (isMounted) setError("Failed to load transaction details.");
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchTransaction();

    return () => {
      isMounted = false;
    };
  }, [id]);

  const handleDownloadInvoice = async () => {
    if (!transaction) return;

    if (!user) {
      toast.critical("You must be logged in to download invoices.");
      return;
    }

    setInvoiceLoading(true);
    try {
      const work = (async () => {
        const result = await paymentService.createInvoiceFromTransaction(transaction.id);
        if (!result.success || !result.invoiceId) {
          throw new Error(result.error || "Failed to generate invoice");
        }

        const apiBase = import.meta.env.VITE_API_URL || "/api";
        const downloadUrl = `${apiBase}/invoices/${result.invoiceId}/download`;
        const response = await fetch(downloadUrl, { credentials: "include" });

        if (!response.ok) {
          let detail = "Try again or contact support.";
          try {
            const errorData = await response.json();
            detail = errorData.error || detail;
          } catch (payloadError) {
            console.error("Failed to parse invoice error payload:", payloadError);
          }
          throw new Error(detail);
        }

        const blob = await response.blob();
        const contentDisposition = response.headers.get("content-disposition");
        const sanitizeFilename = (name: string) =>
          name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
        let filename = `invoice-${result.invoiceNumber || result.invoiceId}.pdf`;
        const filenameMatch = contentDisposition?.match(
          /filename\*?=(?:UTF-8''|"?)([^";\n]+)/i,
        );

        if (filenameMatch && filenameMatch[1]) {
          try {
            filename = sanitizeFilename(decodeURIComponent(filenameMatch[1].replace(/"/g, "")));
          } catch (filenameError) {
            console.warn("Failed to decode invoice filename:", filenameError);
          }
        }

        const blobUrl = window.URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = blobUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(blobUrl);

        return result;
      })();
      toast.promise(work, {
        loading: "Preparing invoice download…",
        success: (result) => `Invoice ${result.invoiceNumber || result.invoiceId} downloaded`,
        error: (e: any) => e?.message || "Failed to download invoice",
      });
      await work;
    } catch (err) {
      console.error("Download invoice error:", err);
      // toast.promise already surfaced
    } finally {
      setInvoiceLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <TerminalPageHeader description="Loading details…" />
        <Card className="border-l-2 border-l-primary/40">
          <CardContent className="p-6">
            <Skeleton className="h-64 w-full" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (error || !transaction) {
    return (
      <div className="space-y-6">
        <TerminalPageHeader description="We could not find the requested transaction." />
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-14 ring-1 ring-foreground/10">
          <EmptyHeader>
            <EmptyMedia>
              <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                <AlertCircle className="size-5 text-primary" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>Transaction Not Available</EmptyTitle>
            <EmptyDescription>
              {error || "We could not find the requested transaction."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={() => navigate(fromPath)}>
              <ArrowLeft className="size-4" />
              {fromLabel}
            </Button>
          </EmptyContent>
        </Empty>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <TerminalPageHeader
        description="Review the transaction information and generate an invoice for your records."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => navigate(fromPath)}>
              <ArrowLeft className="size-4" />
              {fromLabel}
            </Button>
            <Button size="sm" onClick={handleDownloadInvoice} disabled={invoiceLoading}>
              {invoiceLoading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              Download Invoice
            </Button>
          </div>
        }
      />

      <TransactionDetailCard transaction={transaction} />
    </div>
  );
};

export default TransactionDetail;
