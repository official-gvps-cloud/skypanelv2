import { useMemo } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface FilterSidebarOption {
  value: string;
  label: string;
  count?: number;
}

export interface FilterSidebarGroup {
  id: string;
  label: string;
  options: FilterSidebarOption[];
}

export type FilterSidebarValues = Record<string, string[]>;

const EMPTY_VALUES: FilterSidebarValues = {};

interface FilterSidebarProps {
  filters: FilterSidebarGroup[];
  values: FilterSidebarValues;
  onChange: (next: FilterSidebarValues) => void;
  className?: string;
  title?: string;
}

export function FilterSidebar({
  filters,
  values,
  onChange,
  className,
  title = "Filters",
}: FilterSidebarProps) {
  const stableValues = values ?? EMPTY_VALUES;
  const filterList = useMemo(() => filters, [filters]);

  const selectedCount = Object.values(stableValues).reduce(
    (sum, list) => sum + (list?.length ?? 0),
    0,
  );

  const toggle = (groupId: string, optionValue: string, checked: boolean) => {
    const current = stableValues[groupId] ?? [];
    const nextForGroup = checked
      ? current.includes(optionValue)
        ? current
        : [...current, optionValue]
      : current.filter((value) => value !== optionValue);
    const next: FilterSidebarValues = { ...stableValues };
    if (nextForGroup.length === 0) {
      delete next[groupId];
    } else {
      next[groupId] = nextForGroup;
    }
    onChange(next);
  };

  return (
    <aside
      className={cn(
        "flex w-56 shrink-0 flex-col rounded-lg border border-border bg-card",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <p className="text-sm font-medium">{title}</p>
        {selectedCount > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onChange({})}
          >
            Clear
          </Button>
        ) : null}
      </div>
      <ScrollArea className="max-h-[min(28rem,70vh)]">
        <div className="space-y-4 p-3">
          {filterList.length === 0 ? (
            <p className="text-sm text-muted-foreground">No filters.</p>
          ) : (
            filterList.map((group) => {
              const selected = stableValues[group.id] ?? [];
              return (
                <fieldset key={group.id} className="space-y-2">
                  <legend className="text-xs font-medium text-muted-foreground">
                    {group.label}
                  </legend>
                  <div className="space-y-1.5">
                    {group.options.map((option) => {
                      const id = `${group.id}-${option.value}`;
                      const checked = selected.includes(option.value);
                      return (
                        <Label
                          key={option.value}
                          htmlFor={id}
                          className="flex cursor-pointer items-center gap-2 font-normal"
                        >
                          <Checkbox
                            id={id}
                            checked={checked}
                            onCheckedChange={(value) =>
                              toggle(group.id, option.value, value === true)
                            }
                          />
                          <span className="min-w-0 flex-1 truncate text-sm">
                            {option.label}
                          </span>
                          {option.count != null ? (
                            <span className="text-xs text-muted-foreground">
                              {option.count}
                            </span>
                          ) : null}
                        </Label>
                      );
                    })}
                  </div>
                </fieldset>
              );
            })
          )}
        </div>
      </ScrollArea>
    </aside>
  );
}
