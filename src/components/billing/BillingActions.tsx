/**
 * Manage-funds Frame for /billing — free ReUI composition:
 *   Frame stacked dense + accordion sections (c-accordion-7)
 *   IconTile section triggers, NumberField amounts
 */

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Database,
  Plus,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Frame,
  FrameDescription,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/shared/frame";
import { IconTile } from "@/components/reui/icon-tile";
import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
  NumberFieldScrubArea,
} from "@/components/reui/number-field";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { formatBillingAmount } from "@/lib/formatters";

interface BillingActionsProps {
  vpsEnabled: boolean;
  /** Called when the user confirms a crypto top-up amount. */
  onRequestTopup: (
    amount: number,
    description: string,
  ) => void;
}

const PRESET_AMOUNTS = [20, 50, 100, 250, 500];

const usdFmt = (v: number) => formatBillingAmount(v, { absolute: true });

/** Top-up amounts — cents only (external processor). */
function normalizeCentsAmount(amount: number | null): number | null {
  if (amount === null || !Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100) / 100;
}

const numberFieldSquareClass =
  "rounded-none [&_[data-slot=number-field-decrement]]:rounded-none [&_[data-slot=number-field-increment]]:rounded-none";

export function BillingActions({
  vpsEnabled,
  onRequestTopup,
}: BillingActionsProps) {
  const navigate = useNavigate();

  // null (not undefined) so Base UI NumberField mounts controlled-empty.
  // Passing undefined makes useControlled lock into uncontrolled mode and
  // ignore later preset/Max updates.
  const [addFundsAmount, setAddFundsAmount] = useState<number | null>(null);

  const handleAddFunds = () => {
    const amount = normalizeCentsAmount(addFundsAmount);
    if (amount === null) {
      toast.error("Please enter a valid amount");
      return;
    }
    onRequestTopup(amount, `Add ${usdFmt(amount)} to wallet`);
  };

  return (
    <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
      <FrameHeader>
        <FrameTitle>Manage funds</FrameTitle>
        <FrameDescription>
          Top up your wallet or buy egress packs.
        </FrameDescription>
      </FrameHeader>

      <FramePanel className="p-0">
        <Accordion type="single" collapsible className="border-none">
          {/* Add funds */}
          <AccordionItem
            value="add-funds"
            className="border-none px-4 **:data-[slot=accordion-content]:pb-4"
          >
            <AccordionTrigger className="hover:no-underline py-3">
              <span className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <IconTile variant="frame" size="sm" aria-hidden="true">
                  <Plus />
                </IconTile>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-medium">Add funds</span>
                  <span className="text-xs font-normal text-muted-foreground">
                    Top up with crypto or card
                  </span>
                </span>
              </span>
            </AccordionTrigger>
            <AccordionContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {PRESET_AMOUNTS.map((amount) => (
                  <Button
                    key={amount}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setAddFundsAmount(amount)}
                    className={cn(
                      addFundsAmount === amount &&
                        "border-primary bg-primary/10",
                    )}
                  >
                    ${amount}
                  </Button>
                ))}
              </div>

              <div className="flex flex-col gap-3 sm:max-w-md">
                <NumberField
                  id="billing-add-amount"
                  value={addFundsAmount}
                  onValueChange={setAddFundsAmount}
                  min={20}
                  step={0.01}
                  className="gap-1.5"
                >
                  <NumberFieldScrubArea label="Amount" />
                  <NumberFieldGroup className={numberFieldSquareClass}>
                    <NumberFieldDecrement />
                    <NumberFieldInput />
                    <NumberFieldIncrement />
                  </NumberFieldGroup>
                </NumberField>

                <Button
                  type="button"
                  size="sm"
                  className="w-full sm:w-auto"
                  onClick={handleAddFunds}
                >
                  <Plus className="mr-2 size-4" />
                  Add funds
                </Button>
                <p className="text-xs text-muted-foreground">
                  Card, BTC, ETH, USDC, USDT &amp; more — credited once the payment confirms.
                </p>
              </div>
            </AccordionContent>
          </AccordionItem>

          {/* Egress */}
          {vpsEnabled && (
            <AccordionItem
              value="egress"
              className="border-t border-border border-b-0 px-4 **:data-[slot=accordion-content]:pb-4"
            >
              <AccordionTrigger className="hover:no-underline py-3">
                <span className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <IconTile variant="frame" size="sm" aria-hidden="true">
                    <Database />
                  </IconTile>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm font-medium">Egress credits</span>
                    <span className="text-xs font-normal text-muted-foreground">
                      Pre-paid transfer beyond monthly VPS quota
                    </span>
                  </span>
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <Button
                  type="button"
                  size="sm"
                  className="w-full sm:w-auto"
                  onClick={() => navigate("/egress-credits")}
                >
                  <Database className="mr-2 size-4" />
                  Browse credit packs
                </Button>
              </AccordionContent>
            </AccordionItem>
          )}
        </Accordion>
      </FramePanel>
    </Frame>
  );
}
