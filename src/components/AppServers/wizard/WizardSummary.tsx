import type { ReactNode } from "react";
import { Check, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { CheckoutTotal } from "@/components/billing/CheckoutShell";

interface WizardSummaryProps {
  label: string;
  planName?: string;
  planPrice: number;
  regionId: string;
  regionLabel?: string;
  reservedIpAddress?: string | null;
  backupsEnabled: boolean;
  backupPrice: number;
  rootPasswordSet: boolean;
  sshKeyCount: number;
  total: number;
  walletBalance: number;
  funded: boolean;
  children?: ReactNode;
}

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right">{children}</span>
    </div>
  );
}

const PENDING = <span className="text-muted-foreground">—</span>;

/**
 * Order lines for the App Platform checkout summary.
 * The parent card supplies the shell and the sticky column.
 */
export function WizardSummary({
  label,
  planName,
  planPrice,
  regionId,
  regionLabel,
  reservedIpAddress,
  backupsEnabled,
  backupPrice,
  rootPasswordSet,
  sshKeyCount,
  total,
  walletBalance,
  funded,
  children,
}: WizardSummaryProps) {
  const { formatPrice } = useMoneyFormat();

  return (
    <div className="flex flex-col gap-4">
        <div className="font-mono text-xs text-muted-foreground">{label || "assigning…"}</div>

        <div className="flex flex-col gap-2">
          <Row label="Plan">{planName || PENDING}</Row>
          <Row label="Region">
            {regionId ? (
              <>
                <span className="block">{regionLabel || regionId}</span>
                <span className="block font-mono text-xs text-muted-foreground">
                  {regionId}
                </span>
              </>
            ) : (
              PENDING
            )}
          </Row>
          <Row label="IPv4">
            {reservedIpAddress ? (
              <span className="font-mono text-xs">{reservedIpAddress}</span>
            ) : (
              <span className="text-muted-foreground">Automatic</span>
            )}
          </Row>
          <Row label="Backups">
            {backupsEnabled ? "Enabled" : <span className="text-muted-foreground">Off</span>}
          </Row>
          <Row label="Root password">
            {rootPasswordSet ? (
              "••••••••"
            ) : (
              <span className="text-muted-foreground">Not set</span>
            )}
          </Row>
          <Row label="SSH keys">
            {sshKeyCount > 0 ? (
              `${sshKeyCount} selected`
            ) : (
              <span className="text-muted-foreground">None</span>
            )}
          </Row>
        </div>

        <div className="flex flex-col gap-1 border-t border-border pt-3">
          <Row label="Plan / month">
            {planName ? formatPrice(planPrice) : PENDING}
          </Row>
          {backupsEnabled ? (
            <Row label="Backups / month">+{formatPrice(backupPrice)}</Row>
          ) : null}
        </div>

        {children}

        <CheckoutTotal
          label="Monthly total"
          value={formatPrice(total)}
          context="Prepaid month. Cancel is at period end — unused time is not refunded."
        />

        <div className="flex flex-col gap-1 border-t border-border pt-3">
          <Row label="Platform wallet">{formatPrice(walletBalance)}</Row>
          {total > 0 ? (
            <p
              className={cn(
                "flex items-center gap-1.5 text-xs",
                funded ? "text-muted-foreground" : "text-destructive",
              )}
            >
              {funded ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <X className="h-3.5 w-3.5" />
              )}
              {funded
                ? "Balance covers the first month"
                : `Add ${formatPrice(total - walletBalance)} to continue`}
            </p>
          ) : null}
        </div>
    </div>
  );
}
