import { useCallback, useEffect, useMemo, useState, type ComponentProps } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Download,
  Loader2,
  Plus,
  Save,
  Trash2,
  Wallet,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { apiClient } from "@/lib/api";
import { formatCurrency } from "@/lib/formatters";
import { AdminPage } from "@/components/admin/AdminPage";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/reui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { invoiceStatusLabel } from "@/components/billing/billingStatus";

const EMPTY_LINES: InvoiceLine[] = [];
const EMPTY_PAYMENTS: InvoicePayment[] = [];

type InvoiceStatus =
  | "draft"
  | "issued"
  | "partial"
  | "paid"
  | "cancelled"
  | "overdue";

type PaymentMethod = "wallet" | "paypal" | "payram" | "manual" | "credit" | "bank" | "other";

interface InvoiceLine {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  tax: number;
  discount: number;
}

interface InvoicePayment {
  id: string;
  amount: number;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  paymentTransactionId: string | null;
  paidAt: string;
}

interface AdminInvoice {
  id: string;
  organizationId: string;
  organizationName: string | null;
  invoiceNumber: string;
  currency: string;
  dueDate: string | null;
  status: InvoiceStatus;
  taxRate: number;
  discountAmount: number;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  notes: string | null;
  createdAt: string;
  lineItems: InvoiceLine[];
  payments: InvoicePayment[];
}

interface LineDraft {
  description: string;
  quantity: string;
  unitPrice: string;
  tax: string;
  discount: string;
}

const STATUS_VARIANT: Record<
  InvoiceStatus,
  ComponentProps<typeof Badge>["variant"]
> = {
  draft: "warning-light",
  issued: "primary-light",
  partial: "info-light",
  paid: "success-light",
  cancelled: "destructive-light",
  overdue: "destructive-light",
};

function money(amount: number, currency = "USD") {
  return formatCurrency(amount, {
    currency,
    billedUsd: true,
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
}

function toDateInput(value: string | null | undefined): string {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10);
}

function lineDraftFromItem(line: InvoiceLine): LineDraft {
  return {
    description: line.description,
    quantity: String(line.quantity),
    unitPrice: String(line.unitPrice),
    tax: String(line.tax),
    discount: String(line.discount),
  };
}

const EMPTY_LINE_DRAFT: LineDraft = {
  description: "",
  quantity: "1",
  unitPrice: "0",
  tax: "0",
  discount: "0",
};

export function AdminInvoiceDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [invoice, setInvoice] = useState<AdminInvoice | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingHeader, setSavingHeader] = useState(false);
  const [savingLineId, setSavingLineId] = useState<string | null>(null);
  const [addingLine, setAddingLine] = useState(false);
  const [recordingPayment, setRecordingPayment] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const [dueDate, setDueDate] = useState("");
  const [taxRate, setTaxRate] = useState("0");
  const [discountAmount, setDiscountAmount] = useState("0");
  const [status, setStatus] = useState<InvoiceStatus>("issued");
  const [notes, setNotes] = useState("");
  const [lineDrafts, setLineDrafts] = useState<Record<string, LineDraft>>({});
  const [newLine, setNewLine] = useState<LineDraft>(EMPTY_LINE_DRAFT);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("manual");
  const [payReference, setPayReference] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [payTransactionId, setPayTransactionId] = useState("");

  const lineItems = useMemo(
    () => invoice?.lineItems ?? EMPTY_LINES,
    [invoice?.lineItems],
  );
  const payments = useMemo(
    () => invoice?.payments ?? EMPTY_PAYMENTS,
    [invoice?.payments],
  );

  const applyInvoice = useCallback((next: AdminInvoice) => {
    setInvoice(next);
    setDueDate(toDateInput(next.dueDate));
    setTaxRate(String(next.taxRate));
    setDiscountAmount(String(next.discountAmount));
    setStatus(next.status);
    setNotes(next.notes ?? "");
    const drafts: Record<string, LineDraft> = {};
    for (const line of next.lineItems) {
      drafts[line.id] = lineDraftFromItem(line);
    }
    setLineDrafts(drafts);
    setPayAmount(next.balanceDue > 0 ? String(next.balanceDue) : "");
  }, []);

  const loadInvoice = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const data = await apiClient.get<{ success: boolean; invoice: AdminInvoice }>(
        `/admin/billing/invoices/${id}`,
      );
      if (!data.invoice) throw new Error("Invoice not found");
      applyInvoice(data.invoice);
    } catch (error: any) {
      toast.error(error?.message || "Failed to load invoice");
      navigate("/admin/billing?tab=invoices");
    } finally {
      setLoading(false);
    }
  }, [id, applyInvoice, navigate]);

  useEffect(() => {
    void loadInvoice();
  }, [loadInvoice]);

  const locked = invoice?.status === "cancelled";
  const currency = invoice?.currency || "USD";

  const handleSaveHeader = async () => {
    if (!invoice) return;
    setSavingHeader(true);
    try {
      const data = await apiClient.put<{ success: boolean; invoice: AdminInvoice }>(
        `/admin/billing/invoices/${invoice.id}`,
        {
          dueDate: dueDate ? `${dueDate}T00:00:00.000Z` : null,
          taxRate: Number(taxRate),
          discountAmount: Number(discountAmount),
          status,
          notes,
        },
      );
      applyInvoice(data.invoice);
      toast.success("Invoice updated");
    } catch (error: any) {
      toast.error(error?.message || "Failed to update invoice");
    } finally {
      setSavingHeader(false);
    }
  };

  const handleSaveLine = async (lineId: string) => {
    if (!invoice) return;
    const draft = lineDrafts[lineId];
    if (!draft) return;
    setSavingLineId(lineId);
    try {
      const data = await apiClient.put<{ success: boolean; invoice: AdminInvoice }>(
        `/admin/billing/invoices/${invoice.id}/line-items/${lineId}`,
        {
          description: draft.description,
          quantity: Number(draft.quantity),
          unitPrice: Number(draft.unitPrice),
          tax: Number(draft.tax),
          discount: Number(draft.discount),
        },
      );
      applyInvoice(data.invoice);
      toast.success("Line item saved");
    } catch (error: any) {
      toast.error(error?.message || "Failed to save line item");
    } finally {
      setSavingLineId(null);
    }
  };

  const handleDeleteLine = async (lineId: string) => {
    if (!invoice) return;
    setSavingLineId(lineId);
    try {
      const data = await apiClient.delete<{ success: boolean; invoice: AdminInvoice }>(
        `/admin/billing/invoices/${invoice.id}/line-items/${lineId}`,
      );
      applyInvoice(data.invoice);
      toast.success("Line item removed");
    } catch (error: any) {
      toast.error(error?.message || "Failed to remove line item");
    } finally {
      setSavingLineId(null);
    }
  };

  const handleAddLine = async () => {
    if (!invoice) return;
    setAddingLine(true);
    try {
      const data = await apiClient.post<{ success: boolean; invoice: AdminInvoice }>(
        `/admin/billing/invoices/${invoice.id}/line-items`,
        {
          description: newLine.description,
          quantity: Number(newLine.quantity),
          unitPrice: Number(newLine.unitPrice),
          tax: Number(newLine.tax),
          discount: Number(newLine.discount),
        },
      );
      applyInvoice(data.invoice);
      setNewLine(EMPTY_LINE_DRAFT);
      toast.success("Line item added");
    } catch (error: any) {
      toast.error(error?.message || "Failed to add line item");
    } finally {
      setAddingLine(false);
    }
  };

  const handleRecordPayment = async () => {
    if (!invoice) return;
    setRecordingPayment(true);
    try {
      const data = await apiClient.post<{ success: boolean; invoice: AdminInvoice }>(
        `/admin/billing/invoices/${invoice.id}/payments`,
        {
          amount: Number(payAmount),
          method: payMethod,
          reference: payReference || null,
          notes: payNotes || null,
          paymentTransactionId: payTransactionId || null,
        },
      );
      applyInvoice(data.invoice);
      setPayReference("");
      setPayNotes("");
      setPayTransactionId("");
      toast.success("Payment recorded on the invoice (wallet unchanged)");
    } catch (error: any) {
      toast.error(error?.message || "Failed to record payment");
    } finally {
      setRecordingPayment(false);
    }
  };

  const handleDownload = async () => {
    if (!invoice) return;
    setDownloading(true);
    try {
      // Admin route is intentionally unscoped (any org's invoice); getBlob
      // routes failures through apiClient's handler (server error message,
      // .status, 401 auto-logout) unlike a raw fetch.
      const { blob } = await apiClient.getBlob(
        `/admin/billing/invoices/${invoice.id}/download`,
      );
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const safeFilename = `invoice-${invoice.invoiceNumber}.pdf`.replace(
        /[<>:"/\\|?*\x00-\x1f]/g,
        "_",
      );
      link.download = safeFilename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error: any) {
      toast.error(error?.message || "Failed to download invoice");
    } finally {
      setDownloading(false);
    }
  };

  if (loading) {
    return (
      <AdminPage description="Loading invoice…">
        <Skeleton className="h-40 w-full" />
      </AdminPage>
    );
  }

  if (!invoice) return null;

  return (
    <AdminPage
      description={`${invoice.organizationName || "Organization"} · ${invoice.organizationId}`}
      toolbar={
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate("/admin/billing?tab=invoices")}
          >
            <ArrowLeft className="size-4" />
            Invoices
          </Button>
          <Button variant="outline" size="sm" onClick={handleDownload} disabled={downloading}>
            {downloading ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            PDF
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <Alert>
          <Wallet className="size-4" />
          <AlertTitle>Wallet remains the billing source of truth</AlertTitle>
          <AlertDescription>
            Hourly VPS, volume, and egress charges still debit the prepaid org wallet.
            Editing lines, tax, or discount, or recording payment history here does not
            move wallet funds.
          </AlertDescription>
        </Alert>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="border-l-2 border-l-primary/40">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Invoice
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1">
              <p className="font-mono text-sm font-medium">{invoice.invoiceNumber}</p>
              <Badge variant={STATUS_VARIANT[invoice.status]}>
                {invoiceStatusLabel(invoice.status)}
              </Badge>
            </CardContent>
          </Card>
          <Card className="border-l-2 border-l-primary/40">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Total
              </CardTitle>
            </CardHeader>
            <CardContent className="text-lg font-semibold tabular-nums">
              {money(invoice.totalAmount, currency)}
            </CardContent>
          </Card>
          <Card className="border-l-2 border-l-primary/40">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Amount paid
              </CardTitle>
            </CardHeader>
            <CardContent className="text-lg font-semibold tabular-nums">
              {money(invoice.amountPaid, currency)}
            </CardContent>
          </Card>
          <Card className="border-l-2 border-l-primary/40">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Balance due
              </CardTitle>
            </CardHeader>
            <CardContent className="text-lg font-semibold tabular-nums">
              {money(invoice.balanceDue, currency)}
            </CardContent>
          </Card>
        </div>

        <Card className="border-l-2 border-l-primary/40">
          <CardHeader>
            <CardTitle>Invoice settings</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="invoice-due-date">Due date</Label>
              <Input
                id="invoice-due-date"
                type="date"
                value={dueDate}
                disabled={locked}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invoice-tax-rate">Tax rate (%)</Label>
              <Input
                id="invoice-tax-rate"
                type="number"
                min={0}
                max={100}
                step="0.0001"
                value={taxRate}
                disabled={locked}
                onChange={(event) => setTaxRate(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invoice-discount">Header discount</Label>
              <Input
                id="invoice-discount"
                type="number"
                min={0}
                step="0.000001"
                value={discountAmount}
                disabled={locked}
                onChange={(event) => setDiscountAmount(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invoice-status">Status</Label>
              <Select
                value={status}
                onValueChange={(value) => setStatus(value as InvoiceStatus)}
                disabled={locked}
              >
                <SelectTrigger id="invoice-status" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="issued">Issued</SelectItem>
                  <SelectItem value="partial">Partial</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="overdue">Overdue</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="invoice-notes">Notes</Label>
              <Textarea
                id="invoice-notes"
                value={notes}
                disabled={locked}
                onChange={(event) => setNotes(event.target.value)}
              />
            </div>
            <div className="md:col-span-2 lg:col-span-3">
              <Button onClick={handleSaveHeader} disabled={locked || savingHeader}>
                {savingHeader ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                Save settings
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="border-l-2 border-l-primary/40">
          <CardHeader>
            <CardTitle>Line items</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Description</TableHead>
                  <TableHead className="w-24 text-right">Qty</TableHead>
                  <TableHead className="w-32 text-right">Unit</TableHead>
                  <TableHead className="w-28 text-right">Tax</TableHead>
                  <TableHead className="w-28 text-right">Discount</TableHead>
                  <TableHead className="w-32 text-right">Amount</TableHead>
                  <TableHead className="w-[140px]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {lineItems.map((line) => {
                  const draft = lineDrafts[line.id] ?? lineDraftFromItem(line);
                  return (
                    <TableRow key={line.id}>
                      <TableCell>
                        <Input
                          value={draft.description}
                          disabled={locked}
                          onChange={(event) =>
                            setLineDrafts((current) => ({
                              ...current,
                              [line.id]: { ...draft, description: event.target.value },
                            }))
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          className="text-right"
                          type="number"
                          min={0}
                          step="0.000001"
                          value={draft.quantity}
                          disabled={locked}
                          onChange={(event) =>
                            setLineDrafts((current) => ({
                              ...current,
                              [line.id]: { ...draft, quantity: event.target.value },
                            }))
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          className="text-right"
                          type="number"
                          step="0.000001"
                          value={draft.unitPrice}
                          disabled={locked}
                          onChange={(event) =>
                            setLineDrafts((current) => ({
                              ...current,
                              [line.id]: { ...draft, unitPrice: event.target.value },
                            }))
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          className="text-right"
                          type="number"
                          min={0}
                          step="0.000001"
                          value={draft.tax}
                          disabled={locked}
                          onChange={(event) =>
                            setLineDrafts((current) => ({
                              ...current,
                              [line.id]: { ...draft, tax: event.target.value },
                            }))
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          className="text-right"
                          type="number"
                          min={0}
                          step="0.000001"
                          value={draft.discount}
                          disabled={locked}
                          onChange={(event) =>
                            setLineDrafts((current) => ({
                              ...current,
                              [line.id]: { ...draft, discount: event.target.value },
                            }))
                          }
                        />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(line.amount, currency)}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={locked || savingLineId === line.id}
                            onClick={() => void handleSaveLine(line.id)}
                          >
                            {savingLineId === line.id ? (
                              <Loader2 className="size-4 animate-spin" />
                            ) : (
                              <Save className="size-4" />
                            )}
                            Save
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={locked || savingLineId === line.id}
                            onClick={() => void handleDeleteLine(line.id)}
                          >
                            <Trash2 className="size-4" />
                            Remove
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
                <TableRow>
                  <TableCell>
                    <Input
                      placeholder="New line description"
                      value={newLine.description}
                      disabled={locked}
                      onChange={(event) =>
                        setNewLine((current) => ({ ...current, description: event.target.value }))
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      className="text-right"
                      type="number"
                      min={0}
                      step="0.000001"
                      value={newLine.quantity}
                      disabled={locked}
                      onChange={(event) =>
                        setNewLine((current) => ({ ...current, quantity: event.target.value }))
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      className="text-right"
                      type="number"
                      step="0.000001"
                      value={newLine.unitPrice}
                      disabled={locked}
                      onChange={(event) =>
                        setNewLine((current) => ({ ...current, unitPrice: event.target.value }))
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      className="text-right"
                      type="number"
                      min={0}
                      step="0.000001"
                      value={newLine.tax}
                      disabled={locked}
                      onChange={(event) =>
                        setNewLine((current) => ({ ...current, tax: event.target.value }))
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      className="text-right"
                      type="number"
                      min={0}
                      step="0.000001"
                      value={newLine.discount}
                      disabled={locked}
                      onChange={(event) =>
                        setNewLine((current) => ({ ...current, discount: event.target.value }))
                      }
                    />
                  </TableCell>
                  <TableCell />
                  <TableCell>
                    <Button
                      size="sm"
                      disabled={locked || addingLine || !newLine.description.trim()}
                      onClick={() => void handleAddLine()}
                    >
                      {addingLine ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                      Add
                    </Button>
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
            <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 text-sm tabular-nums text-muted-foreground">
              <span>Subtotal {money(invoice.subtotal, currency)}</span>
              <span>Discount {money(invoice.discountAmount, currency)}</span>
              <span>Tax {money(invoice.taxAmount, currency)}</span>
              <span className="font-medium text-foreground">
                Total {money(invoice.totalAmount, currency)}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="border-l-2 border-l-primary/40">
          <CardHeader>
            <CardTitle>Payment history</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No payments recorded on this invoice.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payments.map((payment) => (
                    <TableRow key={payment.id}>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {new Date(payment.paidAt).toLocaleString()}
                      </TableCell>
                      <TableCell className="capitalize">{payment.method}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {payment.reference || payment.paymentTransactionId || "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(payment.amount, currency)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}

            <div className="grid gap-4 border-t border-border pt-4 md:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-2">
                <Label htmlFor="pay-amount">Amount</Label>
                <Input
                  id="pay-amount"
                  type="number"
                  min={0}
                  step="0.000001"
                  value={payAmount}
                  disabled={locked || invoice.balanceDue <= 0}
                  onChange={(event) => setPayAmount(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pay-method">Method</Label>
                <Select
                  value={payMethod}
                  onValueChange={(value) => setPayMethod(value as PaymentMethod)}
                  disabled={locked}
                >
                  <SelectTrigger id="pay-method" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    <SelectItem value="manual">Manual</SelectItem>
                    <SelectItem value="wallet">Wallet (label only)</SelectItem>
                    <SelectItem value="payram">PayRam (card or crypto)</SelectItem>
                    <SelectItem value="credit">Credit</SelectItem>
                    <SelectItem value="bank">Bank</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="pay-reference">Reference</Label>
                <Input
                  id="pay-reference"
                  value={payReference}
                  disabled={locked}
                  onChange={(event) => setPayReference(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pay-txn">Payment transaction ID</Label>
                <Input
                  id="pay-txn"
                  value={payTransactionId}
                  disabled={locked}
                  placeholder="Optional UUID"
                  onChange={(event) => setPayTransactionId(event.target.value)}
                />
              </div>
              <div className="space-y-2 md:col-span-2 lg:col-span-4">
                <Label htmlFor="pay-notes">Notes</Label>
                <Textarea
                  id="pay-notes"
                  value={payNotes}
                  disabled={locked}
                  onChange={(event) => setPayNotes(event.target.value)}
                />
              </div>
              <div>
                <Button
                  onClick={() => void handleRecordPayment()}
                  disabled={locked || recordingPayment || invoice.balanceDue <= 0}
                >
                  {recordingPayment ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Plus className="size-4" />
                  )}
                  Record payment
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </AdminPage>
  );
}

export default AdminInvoiceDetail;
