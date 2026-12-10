import { useEffect, useState } from "react";
import { ArrowLeft, Download, Loader2, AlertCircle } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import type { PaymentTransactionDetail } from "@/services/paymentService";
import { PageHeader } from "@/components/layouts";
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
import { TransactionDetailCard } from "@/components/billing/TransactionDetailCard";

interface AdminTransactionResponse {
  success: boolean;
  transaction?: PaymentTransactionDetail;
  error?: string;
}

/** `/admin/billing/transactions/:id` — cross-org transaction detail. */
export default function AdminTransactionDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const fromPath =
    typeof location.state?.from === "string" &&
    location.state.from.startsWith("/") &&
    !location.state.from.startsWith("//")
      ? location.state.from
      : "/admin/billing";
  const fromLabel = location.state?.fromLabel || "Back to Billing";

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
        const data = await apiClient.get<AdminTransactionResponse>(
          `/admin/billing/transactions/${id}`,
        );
        if (!isMounted) return;

        if (data.success && data.transaction) {
          setTransaction(data.transaction);
          setError(null);
        } else {
          setError(data.error || "Failed to load transaction details.");
        }
      } catch (err: any) {
        console.error("Load admin transaction detail error:", err);
        if (isMounted) {
          setError(err?.message || "Transaction not found");
        }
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

    setInvoiceLoading(true);
    try {
      const work = (async () => {
        const created = await apiClient.post<{
          success: boolean;
          invoiceId?: string;
          invoiceNumber?: string;
          error?: string;
        }>(`/admin/billing/transactions/${transaction.id}/invoice`);

        if (!created?.success || !created.invoiceId) {
          throw new Error(created?.error || "Failed to generate invoice");
        }

        const apiBase = import.meta.env.VITE_API_URL || "/api";
        const response = await fetch(
          `${apiBase}/admin/billing/invoices/${created.invoiceId}/download`,
          { credentials: "include" },
        );

        if (!response.ok) {
          throw new Error("Failed to download invoice");
        }

        const blob = await response.blob();
        const blobUrl = window.URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = blobUrl;
        const safeFilename = `invoice-${created.invoiceNumber || created.invoiceId}.pdf`.replace(
          /[<>:"/\\|?*\x00-\x1f]/g,
          "_",
        );
        link.download = safeFilename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(blobUrl);

        return created;
      })();
      toast.promise(work, {
        loading: "Preparing invoice download…",
        success: (result) =>
          result.invoiceNumber
            ? `Invoice ${result.invoiceNumber} downloaded`
            : "Invoice downloaded",
        error: (e: any) => e?.message || "Failed to download invoice",
      });
      await work;
    } catch (err) {
      console.error("Download admin invoice error:", err);
    } finally {
      setInvoiceLoading(false);
    }
  };

  const backButton = (
    <Button variant="outline" size="sm" onClick={() => navigate(fromPath)}>
      <ArrowLeft className="size-4" />
      {fromLabel}
    </Button>
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Transaction Details" description="Loading details…" />
        <Card>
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
        <PageHeader
          title="Transaction Details"
          description="We could not find the requested transaction."
          actions={backButton}
        />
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
          <EmptyContent>{backButton}</EmptyContent>
        </Empty>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transaction Details"
        description="Review the transaction information and generate an invoice."
        actions={
          <div className="flex items-center gap-2">
            {backButton}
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
      <TransactionDetailCard
        transaction={transaction}
        showVolumesLink={false}
        showOrganization
      />
    </div>
  );
}
