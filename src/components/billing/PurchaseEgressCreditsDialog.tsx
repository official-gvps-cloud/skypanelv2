import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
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
import { Badge } from '@/components/reui/badge';
import { Loader2, Building2, Wallet } from 'lucide-react';
import { toast } from "@/lib/toast";
import { type CreditPack, egressService } from '@/services/egressService';
import { useMoneyFormat } from '@/hooks/useMoneyFormat';

interface PurchaseEgressCreditsDialogProps {
  open: boolean;
  pack: CreditPack | null;
  organizationId: string | undefined;
  organizationName: string | undefined;
  walletBalance: number;
  onOpenChange: (open: boolean) => void;
  onPurchaseSuccess: () => Promise<void> | void;
}

/**
 * Egress credit packs are wallet-funded only — top up the wallet with crypto
 * on /billing first (PayRam hosted checkout), then purchase packs here.
 */
export const PurchaseEgressCreditsDialog: React.FC<PurchaseEgressCreditsDialogProps> = ({
  open,
  pack,
  organizationId,
  organizationName,
  walletBalance,
  onOpenChange,
  onPurchaseSuccess,
}) => {
  const { formatLedgerHourly } = useMoneyFormat();
  const navigate = useNavigate();
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [walletBalanceCurrent, setWalletBalanceCurrent] = useState(walletBalance);

  // Refresh wallet balance when dialog opens
  useEffect(() => {
    if (open && organizationId) {
      egressService.getWalletBalance(organizationId).then((result) => {
        if (result.success && result.data) {
          setWalletBalanceCurrent(result.data.balance);
        }
      });
    }
  }, [open, organizationId]);

  const formatGb = (gb: number) => {
    if (gb >= 1000) {
      return `${(gb / 1000).toFixed(2)} TB`;
    }
    return `${gb.toFixed(2)} GB`;
  };

  const insufficientWallet = walletBalanceCurrent < (pack?.price ?? 0);

  const handleConfirm = async () => {
    if (!pack || !organizationId) return;

    if (insufficientWallet) {
      setError(
        `Insufficient wallet balance. Required: ${formatLedgerHourly(pack.price)}, Available: ${formatLedgerHourly(walletBalanceCurrent)}`
      );
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      const work = egressService.purchaseWithWallet(organizationId, pack.id).then((result) => {
        if (!result.success) {
          throw new Error(result.error || 'Failed to purchase credits');
        }
        return result;
      });
      toast.promise(work, {
        loading: 'Purchasing egress credits…',
        success: `Purchased ${formatGb(pack.gb)} of egress credits`,
        error: (e: any) => e?.message || 'Failed to purchase credits',
      });
      await work;
      await onPurchaseSuccess();
      onOpenChange(false);
    } catch (err) {
      console.error('Wallet purchase error:', err);
      setError('An unexpected error occurred');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Purchase Egress Credits</DialogTitle>
          <DialogDescription>
            Credit packs are purchased with your wallet balance.
          </DialogDescription>
        </DialogHeader>

        {/* Organization badge */}
        {organizationId && organizationName && (
          <div className="flex items-center">
            <Badge
              variant="outline"
              className="text-xs px-2 py-1 border-primary/30 text-primary bg-primary/5"
            >
              <Building2 className="h-3 w-3 mr-1" />
              {organizationName}
            </Badge>
          </div>
        )}

        {/* Pack info */}
        {pack && (
          <div className="rounded-lg border bg-muted/50 p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium text-foreground">{pack.id}</p>
                <p className="text-sm text-muted-foreground">
                  {formatGb(pack.gb)} of egress credits
                </p>
              </div>
              <div className="text-right">
                <p className="text-lg font-bold text-foreground">
                  {formatLedgerHourly(pack.price)}
                </p>
                <p className="text-xs text-muted-foreground">Billed in USD</p>
              </div>
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <Alert variant="destructive">
            <AlertTitle>Purchase Failed</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {/* Wallet (the only funding source) */}
        <div className="space-y-3">
          <p className="text-sm font-medium text-foreground">Pay with:</p>

          <div className="rounded-lg border border-primary bg-primary/5 ring-1 ring-primary p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="rounded-full p-2 bg-primary/20">
                  <Wallet className="h-4 w-4 text-primary" />
                </div>
                <div>
                  <p className="font-medium text-foreground">Wallet Balance</p>
                  <p className="text-sm text-muted-foreground">
                    Current balance:{' '}
                    <span className="font-medium text-foreground">
                      {formatLedgerHourly(walletBalanceCurrent)}
                    </span>
                  </p>
                </div>
              </div>
              <div className="w-4 h-4 rounded-full border-2 border-primary bg-primary" />
            </div>
            {insufficientWallet && (
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-destructive">
                  Insufficient balance — add funds to your wallet first.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onOpenChange(false);
                    navigate('/billing');
                  }}
                  className="w-full sm:w-auto"
                >
                  Top up wallet
                </Button>
              </div>
            )}
          </div>

          <p className="text-xs text-muted-foreground">
            Add funds to your wallet with card or crypto (BTC, ETH, USDC, USDT and more)
            from the Billing page.
          </p>
        </div>

        <DialogFooter className="pt-4">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isProcessing}
          >
            Cancel
          </Button>
          <Button onClick={handleConfirm} disabled={isProcessing || !pack}>
            {isProcessing ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Processing...
              </>
            ) : (
              <>Purchase {pack ? `for ${formatLedgerHourly(pack.price)}` : ''}</>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default PurchaseEgressCreditsDialog;
