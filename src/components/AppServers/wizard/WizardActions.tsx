import { ArrowLeft, ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";

interface WizardActionsProps {
  canGoBack: boolean;
  onBack: () => void;
  isLastStep: boolean;
  /** Null when the step is satisfied; otherwise why Continue/Pay is disabled. */
  blockedReason: string | null;
  busy: boolean;
  onContinue: () => void;
  onSubmit: () => void;
}

/** Sticky footer bar — the only place Back / Continue / Pay live. */
export function WizardActions({
  canGoBack,
  onBack,
  isLastStep,
  blockedReason,
  busy,
  onContinue,
  onSubmit,
}: WizardActionsProps) {
  return (
    <div className="sticky bottom-0 z-10 mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-background/95 px-1 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <p className="order-2 min-h-4 min-w-0 text-xs text-muted-foreground sm:order-1">
        {blockedReason}
      </p>
      <div className="order-1 flex gap-2 sm:order-2 sm:ml-auto">
        <Button
          type="button"
          variant="outline"
          disabled={!canGoBack || busy}
          onClick={onBack}
        >
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          Back
        </Button>
        {isLastStep ? (
          <Button
            type="button"
            disabled={busy || Boolean(blockedReason)}
            onClick={onSubmit}
          >
            {busy ? "Purchasing…" : "Pay month and provision"}
          </Button>
        ) : (
          <Button
            type="button"
            disabled={Boolean(blockedReason)}
            onClick={onContinue}
          >
            Continue
            <ArrowRight className="ml-1.5 h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
