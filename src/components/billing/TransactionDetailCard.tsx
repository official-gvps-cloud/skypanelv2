import { Globe, HardDrive } from "lucide-react";
import { Link } from "react-router-dom";
import type { PaymentTransactionDetail } from "@/services/paymentService";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/reui/badge";
import { paymentStatusVariant } from "@/components/billing/billingStatus";
import { amountClassName, amountSign, amountTone } from "@/lib/invoiceAmounts";

interface TransactionDetailCardProps {
  transaction: PaymentTransactionDetail;
  showVolumesLink?: boolean;
  showOrganization?: boolean;
}

const formatDate = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

function DetailRow({
  label,
  value,
  mono,
  valueClassName,
}: {
  label: string;
  value: string;
  mono?: boolean;
  valueClassName?: string;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>
      <dd
        className={
          "font-medium " +
          (valueClassName ?? "text-foreground ") +
          (mono ? "font-mono text-xs" : "text-sm")
        }
      >
        {value}
      </dd>
    </div>
  );
}

export function TransactionDetailCard({
  transaction,
  showVolumesLink = true,
  showOrganization = false,
}: TransactionDetailCardProps) {
  const { formatLedgerHourly } = useMoneyFormat();

  const formatCurrencyValue = (amount: number | null | undefined): string =>
    formatLedgerHourly(amount, { absolute: true });

  const metadataEntries = transaction.metadata
    ? Object.entries(transaction.metadata)
    : [];
  const filteredMetadataEntries = metadataEntries.filter(([key]) => {
    const normalizedKey = key.replace(/[\s_-]/g, "").toLowerCase();
    return normalizedKey !== "balancebefore" && normalizedKey !== "balanceafter";
  });

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardContent className="space-y-6 p-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold tracking-tight">
              {transaction.description}
            </h2>
            <p className="font-mono text-xs text-muted-foreground">{transaction.id}</p>
          </div>
          <Badge variant={paymentStatusVariant(transaction.status)} size="lg">
            {transaction.status.toUpperCase()}
          </Badge>
        </div>

        <Separator />

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Summary
            </h3>
            <dl className="space-y-2 text-sm">
              <DetailRow label="Description" value={transaction.description} />
              <DetailRow
                label="Amount"
                value={`${amountSign(amountTone(transaction.type === "credit" ? "credit" : "debit", transaction.amount))}${formatCurrencyValue(Math.abs(transaction.amount))} (${transaction.type === "credit" ? "Credit" : "Debit"})`}
                valueClassName={amountClassName(
                  amountTone(transaction.type === "credit" ? "credit" : "debit", transaction.amount),
                )}
              />
              <DetailRow
                label="Balance Before"
                value={
                  transaction.balanceBefore !== null && transaction.balanceBefore !== undefined
                    ? formatCurrencyValue(transaction.balanceBefore)
                    : "N/A"
                }
              />
              <DetailRow
                label="Balance After"
                value={
                  transaction.balanceAfter !== null && transaction.balanceAfter !== undefined
                    ? formatCurrencyValue(transaction.balanceAfter)
                    : "N/A"
                }
              />
              <DetailRow label="Created At" value={formatDate(transaction.createdAt)} />
              <DetailRow label="Updated At" value={formatDate(transaction.updatedAt)} />
            </dl>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Payment Source
            </h3>
            <dl className="space-y-2 text-sm">
              {showOrganization ? (
                <DetailRow
                  label="Organization"
                  value={transaction.organizationName || transaction.organizationId}
                />
              ) : null}
              <DetailRow label="Provider" value={transaction.provider || "Internal"} />
              <DetailRow label="Method" value={transaction.paymentMethod} />
              <DetailRow
                label="Provider Reference"
                value={transaction.providerPaymentId || "N/A"}
              />
              <DetailRow label="Transaction ID" value={transaction.id} mono />
            </dl>
          </div>
        </div>

        {transaction.volumeBilling && (
          <>
            <Separator />
            <div className="rounded-sm border border-border bg-muted/30 p-4">
              <div className="mb-3 flex items-center gap-2">
                <HardDrive className="size-4 text-primary" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                  Block Storage Charge
                </h3>
              </div>
              <dl className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
                <DetailRow
                  label="Volume"
                  value={transaction.volumeBilling.volume_label ?? "—"}
                />
                <DetailRow
                  label="Size"
                  value={
                    transaction.volumeBilling.size_gb != null
                      ? `${transaction.volumeBilling.size_gb} GB`
                      : "—"
                  }
                />
                <DetailRow
                  label="Hours Billed"
                  value={
                    transaction.volumeBilling.hours_billed != null
                      ? `${transaction.volumeBilling.hours_billed}h`
                      : "—"
                  }
                />
                <DetailRow
                  label="Rate"
                  value={
                    transaction.volumeBilling.price_per_gb_hour != null
                      ? `${formatLedgerHourly(Number(transaction.volumeBilling.price_per_gb_hour))}/GB-hr`
                      : "—"
                  }
                />
                <DetailRow
                  label="Region"
                  value={transaction.volumeBilling.volume_region ?? "—"}
                />
                <DetailRow
                  label="Attached To"
                  value={
                    transaction.volumeBilling.vps_label ??
                    (transaction.volumeBilling.vps_id ? "Instance" : "Detached")
                  }
                />
                <div className="col-span-2">
                  <dt className="text-xs uppercase tracking-wider text-muted-foreground">
                    Billing Period
                  </dt>
                  <dd className="font-medium text-foreground">
                    {transaction.volumeBilling.billing_period_start
                      ? formatDate(transaction.volumeBilling.billing_period_start)
                      : "—"}{" "}
                    →{" "}
                    {transaction.volumeBilling.billing_period_end
                      ? formatDate(transaction.volumeBilling.billing_period_end)
                      : "—"}
                  </dd>
                </div>
              </dl>
              {showVolumesLink ? (
                <div className="mt-3">
                  <Link
                    to="/volumes"
                    className="text-xs text-primary hover:underline"
                  >
                    View in Volumes →
                  </Link>
                </div>
              ) : null}
            </div>
          </>
        )}

        {transaction.reservedIpBilling && (
          <>
            <Separator />
            <div className="rounded-sm border border-border bg-muted/30 p-4">
              <div className="mb-3 flex items-center gap-2">
                <Globe className="size-4 text-primary" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                  Reserved IP Charge
                </h3>
              </div>
              <dl className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
                <DetailRow
                  label="Address"
                  value={transaction.reservedIpBilling.address ?? "—"}
                  mono
                />
                <DetailRow
                  label="Region"
                  value={transaction.reservedIpBilling.region ?? "—"}
                />
                <DetailRow
                  label="Hours Billed"
                  value={
                    transaction.reservedIpBilling.hours_billed != null
                      ? `${transaction.reservedIpBilling.hours_billed}h`
                      : "—"
                  }
                />
                <DetailRow
                  label="Rate"
                  value={
                    transaction.reservedIpBilling.hourly_rate != null
                      ? `${formatLedgerHourly(Number(transaction.reservedIpBilling.hourly_rate))}/hr`
                      : "—"
                  }
                />
                <div className="col-span-2">
                  <dt className="text-xs uppercase tracking-wider text-muted-foreground">
                    Billing Period
                  </dt>
                  <dd className="font-medium text-foreground">
                    {transaction.reservedIpBilling.billing_period_start
                      ? formatDate(transaction.reservedIpBilling.billing_period_start)
                      : "—"}{" "}
                    →{" "}
                    {transaction.reservedIpBilling.billing_period_end
                      ? formatDate(transaction.reservedIpBilling.billing_period_end)
                      : "—"}
                  </dd>
                </div>
              </dl>
            </div>
          </>
        )}

        <Separator />
        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Additional Details
          </h3>
          {filteredMetadataEntries.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No additional metadata stored for this transaction.
            </p>
          ) : (
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 md:grid-cols-2">
              {filteredMetadataEntries.map(([key, value]) => (
                <div key={key}>
                  <dt className="text-xs uppercase tracking-wider text-muted-foreground">
                    {key}
                  </dt>
                  <dd className="break-words text-sm text-muted-foreground">
                    {typeof value === "object" && value !== null
                      ? JSON.stringify(value)
                      : String(value)}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
