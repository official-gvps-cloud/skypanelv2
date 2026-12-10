import { useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import PayRamTopupDialog from "@/components/billing/PayRamTopupDialog";
import { useWalletBalance } from "@/components/billing/useBillingData";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";

/** In-wizard top-up card — App Platform bills the shared main wallet. */
export function PlatformWalletFundCard({ needed }: { needed?: number }) {
  const { formatPrice } = useMoneyFormat();
  const wallet = useWalletBalance();
  const [amount, setAmount] = useState(needed && needed > 0 ? String(needed) : "20");
  const [topupOpen, setTopupOpen] = useState(false);
  const balance = wallet.data ?? 0;
  const parsed = Number(amount);

  return (
    <div className="flex flex-col gap-3">
        <div className="text-xs text-muted-foreground">Main wallet</div>
        <div className="text-lg font-medium tabular-nums">{formatPrice(balance)}</div>
        {needed != null && needed > 0 && balance < needed && (
          <p className="text-sm text-destructive">
            This plan costs {formatPrice(needed)}. Add funds here — you do not need to leave this page.
          </p>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="platform-fund-amount">Amount</Label>
            <Input
              id="platform-fund-amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div className="flex items-end gap-2">
            <Button type="button" onClick={() => setTopupOpen(true)}>
              Add funds
            </Button>
          </div>
        </div>
      <PayRamTopupDialog
        open={topupOpen}
        amount={Number.isFinite(parsed) ? parsed : null}
        description="Add funds to your wallet"
        onOpenChange={setTopupOpen}
        onPaymentSuccess={async () => {
          toast.success("Wallet updated");
          await wallet.refetch();
        }}
      />
    </div>
  );
}
