import { useState } from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";
import { useCurrency } from "@/contexts/CurrencyContext";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

interface CurrencySelectProps {
  id?: string;
  /** compact = header/topbar code-only trigger; form = full-width trigger */
  variant?: "compact" | "form";
  className?: string;
}

export function CurrencySelect({
  id,
  variant = "compact",
  className,
}: CurrencySelectProps) {
  const { currency, setCurrency, currencies } = useCurrency();
  const [open, setOpen] = useState(false);
  const isForm = variant === "form";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          size={isForm ? "default" : "sm"}
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label="Display currency"
          className={cn(
            "justify-between font-normal",
            isForm ? "w-full" : "min-w-[4.5rem] border-border/60 bg-transparent",
            className,
          )}
        >
          {currency}
          <ChevronDown className="size-4 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 gap-0 p-1">
        <div
          role="listbox"
          aria-label="Display currency"
          className="grid grid-cols-4 gap-0.5"
        >
          {currencies.map((item) => {
            const selected = item.code === currency;
            return (
              <button
                key={item.code}
                type="button"
                role="option"
                aria-selected={selected}
                title={item.label}
                className={cn(
                  "rounded-md px-1.5 py-1.5 text-center text-xs font-medium tabular-nums transition-colors",
                  selected
                    ? "bg-primary/15 text-primary"
                    : "text-foreground hover:bg-muted",
                )}
                onClick={() => {
                  setCurrency(item.code);
                  setOpen(false);
                }}
              >
                {item.code}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
