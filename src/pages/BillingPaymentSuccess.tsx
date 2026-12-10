/**
 * Crypto payment return page — /billing/payment/success
 *
 * Landing page after the PayRam hosted checkout (if the PayRam dashboard is
 * configured to redirect back). Redirects are UX only — the signed webhook
 * credits the wallet server-side — so this page simply tracks the top-up
 * intent to its terminal state. If no ?ref= is present it falls back to the
 * org's latest active intent.
 *
 * Matches the billing panel system: TerminalPageHeader on top, TerminalPanel
 * body with a ReUI Alert for status.
 */

import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle, Loader2, XCircle } from "lucide-react";
import { paymentService, type PayramTopupIntent } from "../services/paymentService";
import { Button } from "@/components/ui/button";
import { TerminalPanel, TerminalPageHeader } from "@/components/terminal";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { formatBillingAmount } from "@/lib/formatters";

const POLL_INTERVAL_MS = 5000;
/** Keep polling long enough for slow on-chain confirmations (BTC can take a while). */
const MAX_POLL_MS = 10 * 60 * 1000;

const usdFmt = (v: number | null | undefined) =>
  formatBillingAmount(v ?? 0, { absolute: true });

const BillingPaymentSuccess: React.FC = () => {
  const navigate = useNavigate();
  const [status, setStatus] = useState<"processing" | "success" | "error">("processing");
  const [message, setMessage] = useState("Checking your payment…");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const startedAt = Date.now();
    const params = new URLSearchParams(window.location.search);
    const refParam = params.get("ref") || params.get("reference_id");

    const finish = (intent: PayramTopupIntent | null) => {
      setStatus("success");
      setMessage(
        intent
          ? `Payment received — ${usdFmt(
              intent.filledAmountUsd ?? intent.amountRequestedUsd,
            )} credited to your wallet.`
          : "Payment received — your wallet has been credited.",
      );
    };

    const poll = async () => {
      let intent: PayramTopupIntent | null = null;
      if (refParam) {
        intent = await paymentService.getPayramIntentStatus(refParam);
      } else {
        intent = await paymentService.getLatestPayramIntent();
      }

      if (cancelled) return;

      if (intent && intent.creditedAt) {
        finish(intent);
        return;
      }
      if (intent && intent.status === "cancelled") {
        setStatus("error");
        setMessage(
          "This payment window expired without a completed payment. Nothing was charged — start a new top-up on the Billing page.",
        );
        return;
      }
      if (!intent && !refParam) {
        setStatus("error");
        setMessage(
          "No top-up found for your organization. If you just completed a payment, the credit will land automatically — check the Billing page.",
        );
        return;
      }
      if (!intent && refParam) {
        setStatus("error");
        setMessage("We could not find that payment reference. If you completed a payment, the credit will land automatically — check the Billing page.");
        return;
      }
      if (Date.now() - startedAt > MAX_POLL_MS) {
        setStatus("error");
        setMessage(
          "Still waiting for the payment to confirm. You can leave this page — the credit lands automatically and you will be notified.",
        );
        return;
      }

      setMessage(
        intent?.status === "partially_filled" && intent.filledAmountUsd != null
          ? `Partially paid — ${usdFmt(intent.filledAmountUsd)} of ${usdFmt(
              intent.amountRequestedUsd,
            )} received. Send the remainder from the checkout page.`
          : "Waiting for your payment to confirm…",
      );
      timerRef.current = setTimeout(poll, POLL_INTERVAL_MS);
    };

    void poll();

    return () => {
      cancelled = true;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <div className="space-y-6 p-4 sm:p-8">
      <div className="mx-auto max-w-xl space-y-6">
        <TerminalPageHeader
          description="Payment status for your wallet top-up."
        />

        <TerminalPanel title="Payment Status" bodyClassName="p-6">
          <div className="space-y-6">
            {status === "processing" && (
              <div className="flex flex-col items-center gap-3 py-6 text-center">
                <Loader2 className="size-12 animate-spin text-muted-foreground" />
                <p className="text-sm text-muted-foreground">{message}</p>
              </div>
            )}

            {status === "success" && (
              <Alert variant="success">
                <CheckCircle />
                <AlertTitle>Payment credited</AlertTitle>
                <AlertDescription>{message}</AlertDescription>
              </Alert>
            )}

            {status === "error" && (
              <Alert variant="destructive">
                <XCircle />
                <AlertTitle>Payment not completed</AlertTitle>
                <AlertDescription>{message}</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-col items-center justify-center gap-3 border-t border-border pt-6 sm:flex-row">
              <Button onClick={() => navigate("/billing")} className="w-full sm:w-auto">
                Back to Billing
              </Button>
              <Button
                variant="outline"
                onClick={() => navigate("/dashboard")}
                disabled={status === "processing"}
                className="w-full sm:w-auto"
              >
                Go to Dashboard
              </Button>
            </div>
          </div>
        </TerminalPanel>
      </div>
    </div>
  );
};

export default BillingPaymentSuccess;
