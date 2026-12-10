/**
 * Crypto payment cancel return page — /billing/payment/cancel
 *
 * Redesigned to match the billing panel system: TerminalPageHeader +
 * TerminalPanel with a ReUI Alert (warning tone for a user-initiated cancel).
 * Page-level `font-mono` removed.
 */

import { useNavigate } from "react-router-dom";
import { XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TerminalPanel, TerminalPageHeader } from "@/components/terminal";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";

const BillingPaymentCancel: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="space-y-6 p-4 sm:p-8">
      <div className="mx-auto max-w-xl space-y-6">
        <TerminalPageHeader
          description="The checkout was cancelled before completion."
        />

        <TerminalPanel title="Payment Status" bodyClassName="p-6">
          <div className="space-y-6">
            <Alert variant="warning">
              <XCircle />
              <AlertTitle>Checkout cancelled</AlertTitle>
              <AlertDescription>
                The payment was cancelled. Your wallet balance has not
                changed. You can restart the process whenever you are ready.
              </AlertDescription>
            </Alert>

            <div className="flex flex-col items-center justify-center gap-3 border-t border-border pt-6 sm:flex-row">
              <Button onClick={() => navigate("/billing")} className="w-full sm:w-auto">
                Back to Billing
              </Button>
              <Button
                variant="outline"
                onClick={() => navigate("/dashboard")}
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

export default BillingPaymentCancel;
