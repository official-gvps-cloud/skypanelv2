import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/reui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import {
  paymentService,
  type PayramTopupIntent,
} from '@/services/paymentService';
import { formatBillingAmount, formatBillingDate, formatRemainingTime } from '@/lib/formatters';

/** A still-open checkout to reopen instead of creating a fresh intent. */
export interface PayramResumeIntent {
  referenceId: string;
  checkoutUrl: string;
  expiresAt: string;
}

interface PayRamTopupDialogProps {
  open: boolean;
  amount: number | null;
  description: string;
  onOpenChange: (open: boolean) => void;
  onPaymentSuccess: (data?: Record<string, unknown>) => Promise<void> | void;
  onPaymentCancel?: () => void;
  onError?: (message: string) => void;
  /**
   * Resume an existing pending top-up (pending-top-up banner): seed straight
   * into the waiting phase with the stored checkout link instead of running
   * create-payment again.
   */
  resumeIntent?: PayramResumeIntent | null;
}

/** A payment denied by FraudLabsPro review screening (HTTP 403 code 'fraud_review'). */
interface FraudReview {
  reason: string;
  fraudlabsproId?: string;
}

/**
 * Build a /support deep link that auto-opens a pre-filled ticket. The blocked
 * user pastes/keeps the FraudLabsPro transaction id so an admin can look up the
 * record. Support.tsx reads `create`, `subject`, `description`, `category`.
 */
function buildFraudTicketUrl(fraudlabsproId?: string, reason?: string): string {
  const idLine = fraudlabsproId
    ? `FraudLabs Transaction ID: ${fraudlabsproId}`
    : 'FraudLabs Transaction ID: (not provided)';
  const description = [
    'My wallet top-up was flagged for review and could not be completed.',
    '',
    idLine,
    reason ? `Reason shown: ${reason}` : '',
    '',
    'Please review this transaction and let me know how to proceed.',
  ]
    .filter((line) => line !== null && line !== undefined)
    .join('\n');

  const params = new URLSearchParams({
    create: '1',
    category: 'billing',
    subject: 'Payment flagged for review',
    description,
  });
  return `/support?${params.toString()}`;
}

/**
 * Inline alert shown when a payment is denied by FraudLabsPro review. Surfaces
 * the FraudLabsPro transaction id and a pre-filled support-ticket link so the
 * user can ask an admin to investigate.
 */
const FraudReviewNotice: React.FC<{ review: FraudReview }> = ({ review }) => (
  <Alert variant="destructive">
    <ShieldAlert />
    <AlertTitle>Payment flagged for review</AlertTitle>
    <AlertDescription>
      <p>{review.reason || 'This payment was flagged for manual review.'}</p>
      <p className="mt-1 text-xs">
        Reference for support: <code>{review.fraudlabsproId || '(not provided)'}</code>
      </p>
      <Button variant="outline" size="sm" className="mt-2" asChild>
        <a href={buildFraudTicketUrl(review.fraudlabsproId, review.reason)}>
          Contact support
        </a>
      </Button>
    </AlertDescription>
  </Alert>
);

const usdFmt = (v: number | null | undefined) =>
  formatBillingAmount(v ?? 0, { absolute: true });

type Phase = 'confirm' | 'creating' | 'waiting' | 'credited' | 'cancelled';

const POLL_INTERVAL_MS = 5000;

/**
 * Wallet top-up dialog (PayRam hosted checkout).
 *
 * Step 1 — confirm the amount; POST /payments/create-payment creates a PayRam
 * payment session and opens the hosted checkout (customer picks coin/network
 * there — BTC, ETH/USDC/USDT on Ethereum/Base/Polygon, TRX USDT — or card via
 * the built-in fiat on-ramp when enabled on the PayRam instance).
 * Step 2 — wait: poll the org-scoped intent status while the payment settles.
 * The signed PayRam webhook credits the wallet server-side; polling is UX only
 * (it also triggers server-side reconciliation of stale intents).
 * Over/underpayment is credited at actual received USD automatically.
 */
export const PayRamTopupDialog: React.FC<PayRamTopupDialogProps> = ({
  open,
  amount,
  description,
  onOpenChange,
  onPaymentSuccess,
  onPaymentCancel,
  onError,
  resumeIntent,
}) => {
  const [phase, setPhase] = useState<Phase>('confirm');
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [referenceId, setReferenceId] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [intent, setIntent] = useState<PayramTopupIntent | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [fraudReview, setFraudReview] = useState<FraudReview | null>(null);
  const [popupBlocked, setPopupBlocked] = useState(false);

  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollCancelled = useRef(false);

  const stopPolling = useCallback(() => {
    pollCancelled.current = true;
    if (pollTimer.current) {
      clearTimeout(pollTimer.current);
      pollTimer.current = null;
    }
  }, []);

  // Reset whenever the dialog (re)opens. A resumeIntent (pending-top-up
  // banner) skips create-payment and polls the existing checkout instead.
  useEffect(() => {
    if (!open) {
      stopPolling();
      return;
    }
    pollCancelled.current = false;
    if (resumeIntent) {
      setPhase('waiting');
      setReferenceId(resumeIntent.referenceId);
      setCheckoutUrl(resumeIntent.checkoutUrl);
      setExpiresAt(resumeIntent.expiresAt);
    } else {
      setPhase('confirm');
      setReferenceId(null);
      setCheckoutUrl(null);
      setExpiresAt(null);
    }
    setIntent(null);
    setCreateError(null);
    setFraudReview(null);
    setPopupBlocked(false);
  }, [open, resumeIntent, stopPolling]);

  // 1s re-render tick for the payment-window countdown while waiting.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (phase !== 'waiting') return;
    setNowMs(Date.now());
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [phase, referenceId]);

  useEffect(() => stopPolling, [stopPolling]);

  const openCheckout = useCallback((url: string) => {
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    // Popup blockers (window.open outside a direct gesture) — fall back to a
    // prominent manual open button.
    setPopupBlocked(!win);
  }, []);

  const handleCreate = useCallback(async () => {
    if (amount === null) return;
    setPhase('creating');
    setCreateError(null);
    setFraudReview(null);

    const result = await paymentService.createCryptoTopup({
      amount,
      currency: 'USD',
      description,
    });

    if (!result.success || !result.referenceId || !result.checkoutUrl) {
      if (result.code === 'fraud_review') {
        setFraudReview({
          reason: result.error || 'This payment was flagged for manual review.',
          fraudlabsproId: result.fraudlabsproId,
        });
      } else {
        setCreateError(result.error || 'Could not start the checkout.');
        onError?.(result.error || 'Could not start the checkout.');
      }
      setPhase('confirm');
      return;
    }

    setReferenceId(result.referenceId);
    setCheckoutUrl(result.checkoutUrl);
    setExpiresAt(result.expiresAt ?? null);
    setIntent(null);
    setPhase('waiting');
    openCheckout(result.checkoutUrl);
  }, [amount, description, onError, openCheckout]);

  // Status polling loop — runs only while phase === 'waiting'.
  useEffect(() => {
    if (phase !== 'waiting' || !referenceId || !open) return;

    let cancelled = false;
    const tick = async () => {
      const current = await paymentService.getPayramIntentStatus(referenceId);
      if (cancelled) return;
      if (current) {
        setIntent(current);
        if (current.creditedAt) {
          // Credit confirmed — close first (Radix overlay race, mirrors the
          // retired PayPal dialog), then notify the orchestrator.
          setPhase('credited');
          stopPolling();
          onOpenChange(false);
          void onPaymentSuccess({
            referenceId: current.referenceId ?? referenceId,
            creditedAmount: current.filledAmountUsd ?? current.amountRequestedUsd,
          });
          return;
        }
        if (current.status === 'cancelled') {
          setPhase('cancelled');
          stopPolling();
          return;
        }
      }
      pollTimer.current = setTimeout(tick, POLL_INTERVAL_MS);
    };
    pollTimer.current = setTimeout(tick, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      if (pollTimer.current) {
        clearTimeout(pollTimer.current);
        pollTimer.current = null;
      }
    };
  }, [phase, referenceId, open, onOpenChange, onPaymentSuccess, stopPolling]);

  const handleManualClose = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen && phase === 'waiting') {
        stopPolling();
        onPaymentCancel?.();
      }
      onOpenChange(nextOpen);
    },
    [phase, onPaymentCancel, onOpenChange, stopPolling],
  );

  const confirmationProgress =
    intent?.confirmationCurrent != null &&
    intent?.confirmationRequired != null &&
    intent.confirmationRequired > 0 &&
    intent.status !== 'cancelled'
      ? `${Math.min(intent.confirmationCurrent, intent.confirmationRequired)}/${intent.confirmationRequired}`
      : null;

  return (
    <Dialog open={open} onOpenChange={handleManualClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {phase === 'waiting' ? 'Complete your payment' : 'Add funds'}
          </DialogTitle>
          <DialogDescription>
            {phase === 'waiting'
              ? 'Pick how to pay on the checkout page — crypto, or card via the built-in on-ramp. Your wallet is credited automatically once the payment confirms.'
              : 'Pay with card, or BTC, ETH, USDC, USDT and more across Ethereum, Base, Polygon and Tron.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {fraudReview && <FraudReviewNotice review={fraudReview} />}

          {createError && (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertTitle>Could not start checkout</AlertTitle>
              <AlertDescription>{createError}</AlertDescription>
            </Alert>
          )}

          {phase !== 'waiting' && (
            <div className="rounded-lg border border-border bg-muted/30 p-4 space-y-1.5">
              <p className="text-xs text-muted-foreground">Amount to add</p>
              <p className="text-2xl font-semibold tabular-nums">{usdFmt(amount)}</p>
              <p className="text-xs text-muted-foreground">{description}</p>
            </div>
          )}

          {phase === 'waiting' && intent && (
            <div className="rounded-lg border border-border bg-muted/30 p-4 space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs text-muted-foreground">Requested</p>
                <p className="text-sm font-medium tabular-nums">
                  {usdFmt(intent.amountRequestedUsd)}
                </p>
              </div>
              {intent.filledAmountUsd != null && intent.status === 'partially_filled' && (
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-xs text-muted-foreground">Received so far</p>
                  <p className="text-sm font-medium tabular-nums text-amber-600 dark:text-amber-400">
                    {usdFmt(intent.filledAmountUsd)}
                  </p>
                </div>
              )}
              {confirmationProgress && (
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">Confirmations</p>
                  <p className="text-sm font-medium tabular-nums">{confirmationProgress}</p>
                </div>
              )}
              {(() => {
                // Prefer the polled intent's expiry; the create response is
                // the pre-poll fallback (same instant).
                const expirySource = intent?.expiresAt ?? expiresAt;
                if (!expirySource) return null;
                const expiryMs = new Date(expirySource).getTime();
                return (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">Payment window ends</p>
                    <p className="text-xs text-muted-foreground">
                      <span className="tabular-nums">
                        in {formatRemainingTime(expiryMs - nowMs)}
                      </span>{' '}
                      <span
                        className="text-muted-foreground/70"
                        title={formatBillingDate(expirySource)}
                      >
                        ({new Date(expirySource).toLocaleTimeString(undefined, {
                          hour: 'numeric',
                          minute: '2-digit',
                        })})
                      </span>
                    </p>
                  </div>
                );
              })()}
            </div>
          )}

          {phase === 'waiting' && (
            <Alert>
              <Clock />
              <AlertTitle>
                {intent?.status === 'partially_filled'
                  ? 'Partially paid — send the remainder'
                  : 'Waiting for your payment'}
              </AlertTitle>
              <AlertDescription>
                {intent?.status === 'partially_filled'
                  ? `We've received ${usdFmt(intent.filledAmountUsd)} of ${usdFmt(intent.amountRequestedUsd)}. Send the remaining amount to the same checkout — the wallet is credited at the total actually received.`
                  : 'This page updates automatically. You can close this dialog and keep using the panel — the credit lands on its own and you will be notified.'}
              </AlertDescription>
            </Alert>
          )}

          {phase === 'cancelled' && (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertTitle>Payment window expired</AlertTitle>
              <AlertDescription>
                The checkout link expired without a completed payment. Nothing was charged.
                Start a new top-up to get a fresh link.
              </AlertDescription>
            </Alert>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          {checkoutUrl && (phase === 'waiting' || phase === 'cancelled') && (
            <Button
              type="button"
              variant="outline"
              onClick={() => openCheckout(checkoutUrl)}
              disabled={phase === 'cancelled'}
            >
              <ExternalLink className="mr-2 size-4" />
              Open payment page
            </Button>
          )}

          {phase === 'confirm' || phase === 'creating' ? (
            <Button
              type="button"
              onClick={() => void handleCreate()}
              disabled={amount === null || amount <= 0 || phase === 'creating'}
            >
              {phase === 'creating' ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  Creating checkout…
                </>
              ) : (
                'Continue to checkout'
              )}
            </Button>
          ) : null}

          {phase === 'cancelled' && (
            <Button
              type="button"
              onClick={() => {
                setPhase('confirm');
                setIntent(null);
                setCheckoutUrl(null);
                setReferenceId(null);
              }}
            >
              Start a new top-up
            </Button>
          )}
        </DialogFooter>

        {popupBlocked && phase === 'waiting' && checkoutUrl && (
          <p className={cn('text-xs text-muted-foreground')}>
            The checkout page could not open automatically (popup blocked) — use
            the “Open payment page” button above.
          </p>
        )}

        {phase === 'credited' && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <CheckCircle2 className="size-4 text-emerald-500" />
            Payment credited to your wallet.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default PayRamTopupDialog;
