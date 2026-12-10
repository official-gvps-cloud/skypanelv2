/**
 * Pending-top-up resume banner for /billing.
 *
 * Closing the top-up dialog mid-payment never cancels the PayRam checkout —
 * the hosted link stays payable until it expires (and the webhook still
 * credits). This banner surfaces the org's latest still-open intent so the
 * customer can get back to that checkout, which is exactly what the
 * dialog-close toast tells them they can do.
 */
import React, { useEffect, useMemo, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/reui/alert';
import { Button } from '@/components/ui/button';
import { Clock } from 'lucide-react';

import { formatBillingAmount, formatBillingDate, formatRemainingTime } from '@/lib/formatters';
import type { PayramTopupIntent } from '@/services/paymentService';
import { useLatestPayramIntent } from './useBillingData';

interface PendingTopupBannerProps {
  /** Opens the top-up dialog in resume mode and the hosted checkout tab. */
  onResume: (intent: PayramTopupIntent) => void;
}

/** Still payable: non-terminal, uncredited, unexpired, with a checkout link. */
function isResumable(intent: PayramTopupIntent | null): intent is PayramTopupIntent {
  if (!intent) return false;
  if (intent.creditedAt !== null) return false;
  if (intent.status !== 'open' && intent.status !== 'partially_filled') return false;
  if (!intent.checkoutUrl || !intent.referenceId) return false;
  return new Date(intent.expiresAt).getTime() > Date.now();
}

const usdFmt = (v: number | null | undefined) =>
  formatBillingAmount(v ?? 0, { absolute: true });

export const PendingTopupBanner: React.FC<PendingTopupBannerProps> = ({ onResume }) => {
  const { data: latest } = useLatestPayramIntent();
  // Per-intent dismissal — a new pending intent shows the banner again.
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  // 1s re-render tick for the live countdown while the banner is visible.
  const [nowMs, setNowMs] = useState(() => Date.now());

  const intent = useMemo(
    () => (isResumable(latest) && latest.id !== dismissedId ? latest : null),
    [latest, dismissedId],
  );

  const shownId = intent?.id;
  useEffect(() => {
    if (!shownId) return;
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [shownId]);

  if (!intent) return null;

  const remainingMs = new Date(intent.expiresAt).getTime() - nowMs;
  const partiallyPaid =
    intent.status === 'partially_filled' && intent.filledAmountUsd != null;

  return (
    <Alert>
      <Clock />
      <AlertTitle>Top-up in progress</AlertTitle>
      <AlertDescription>
        <p>
          {partiallyPaid
            ? `We've received ${usdFmt(intent.filledAmountUsd)} of ${usdFmt(intent.amountRequestedUsd)} — send the remainder to finish the top-up.`
            : `A ${usdFmt(intent.amountRequestedUsd)} wallet top-up checkout is still open.`}{' '}
          The payment window ends in{' '}
          <span className="tabular-nums">{formatRemainingTime(remainingMs)}</span>{' '}
          <span className="text-muted-foreground/70" title={formatBillingDate(intent.expiresAt)}>
            (at{' '}
            {new Date(intent.expiresAt).toLocaleTimeString(undefined, {
              hour: 'numeric',
              minute: '2-digit',
            })}
            )
          </span>
          .
        </p>
        <div className="mt-2 flex gap-2">
          <Button type="button" size="sm" onClick={() => onResume(intent)}>
            Complete payment
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setDismissedId(intent.id)}
          >
            Dismiss
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
};

export default PendingTopupBanner;
