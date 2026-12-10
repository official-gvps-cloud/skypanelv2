/**
 * ComboPicker — ReUI-style combobox picker (Popover + Command + Button).
 *
 * ReUI ships no Select component; its blocks (sheet-1, form-1, etc.) compose
 * pickers from shadcn Popover + Command. This wraps that pattern generically
 * for ticket detail fields (priority / category / assignee).
 */

import * as React from "react";
import { Check, ChevronDown, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface ComboPickerOption<T extends string> {
  value: T;
  label: string;
  /** Optional leading icon (e.g. colored status dot). */
  icon?: React.ReactNode;
  /** Optional secondary line for the option (e.g. email). */
  hint?: React.ReactNode;
}

interface ComboPickerProps<T extends string> {
  value: T | null | undefined;
  options: ComboPickerOption<T>[];
  onValueChange: (value: T) => void;
  placeholder?: string;
  /** Show the search input (default true). Disable for tiny enum lists. */
  searchable?: boolean;
  /** Trigger button size. */
  size?: "sm" | "default";
  className?: string;
  popoverClassName?: string;
  emptyText?: string;
}

export function ComboPicker<T extends string>({
  value,
  options,
  onValueChange,
  placeholder = "Select…",
  searchable = true,
  size = "sm",
  className,
  popoverClassName,
  emptyText = "No results",
}: ComboPickerProps<T>) {
  const [open, setOpen] = React.useState(false);
  const selected = options.find((o) => o.value === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size={size}
          role="combobox"
          aria-expanded={open}
          className={cn(
            // min-w-0 overrides Button's baked-in shrink-0 so w-full can
            // honor a constrained parent (e.g. 320px Details rail).
            "w-full min-w-0 max-w-full justify-between font-normal",
            !selected && "text-muted-foreground",
            className,
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            {selected?.icon}
            <span className="truncate">
              {selected?.label ?? placeholder}
            </span>
          </span>
          <ChevronDown className="size-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className={cn("w-[var(--radix-popover-trigger-width)] p-0", popoverClassName)}
      >
        <Command>
          {searchable && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <CommandInput
                placeholder="Search…"
                className="h-8 border-0 pl-8 text-xs focus-visible:ring-0"
              />
            </div>
          )}
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={`${option.label} ${typeof option.hint === "string" ? option.hint : ""} ${option.value}`}
                  onSelect={() => {
                    onValueChange(option.value);
                    setOpen(false);
                  }}
                  className="gap-2"
                >
                  {option.icon}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{option.label}</div>
                    {option.hint && (
                      <div className="truncate text-xs text-muted-foreground">
                        {option.hint}
                      </div>
                    )}
                  </div>
                  <Check
                    className={cn(
                      "size-4 shrink-0",
                      value === option.value ? "opacity-100" : "opacity-0",
                    )}
                  />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export default ComboPicker;
