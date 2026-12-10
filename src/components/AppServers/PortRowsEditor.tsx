import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, X } from "lucide-react";
import { emptyPortRow, type PortRowValue } from "@/lib/platformPortRows";

export function PortRowsEditor({
  rows,
  onChange,
  webService,
}: {
  rows: PortRowValue[];
  onChange: (rows: PortRowValue[]) => void;
  /** The app's web service name — extra ports on it are rejected server-side; hint locally. */
  webService?: string;
}) {
  const update = (i: number, patch: Partial<PortRowValue>) => {
    onChange(rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  };
  return (
    <div className="space-y-2">
      {rows.length === 0 && (
        <p className="text-xs text-muted-foreground">
          No extra ports. Add one to publish another service or port on 127.0.0.1 (TCP or UDP) alongside the web port.
        </p>
      )}
      {rows.map((row, i) => (
        <div key={i} className="grid grid-cols-[1fr_80px_80px_80px_28px] items-center gap-2">
          <div className="space-y-1">
            {i === 0 && <Label className="text-xs">Service</Label>}
            <Input
              className="font-mono text-xs"
              placeholder="db"
              value={row.service}
              onChange={(e) => update(i, { service: e.target.value })}
            />
            {webService && row.service.trim() === webService && (
              <p className="text-xs text-destructive">
                This is the web service — set its port above, not here.
              </p>
            )}
          </div>
          <div className="space-y-1">
            {i === 0 && <Label className="text-xs">Container</Label>}
            <Input
              className="font-mono text-xs"
              inputMode="numeric"
              placeholder="5432"
              value={row.target}
              onChange={(e) => update(i, { target: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            {i === 0 && <Label className="text-xs">Host</Label>}
            <Input
              className="font-mono text-xs"
              inputMode="numeric"
              placeholder="auto"
              value={row.published}
              onChange={(e) => update(i, { published: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            {i === 0 && <Label className="text-xs">Proto</Label>}
            <select
              className="h-9 w-full border bg-background px-2 text-xs"
              value={row.protocol}
              onChange={(e) => update(i, { protocol: e.target.value as "tcp" | "udp" })}
            >
              <option value="tcp">tcp</option>
              <option value="udp">udp</option>
            </select>
          </div>
          <div className="flex items-end pb-0.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-9 w-9 p-0"
              onClick={() => onChange(rows.filter((_, idx) => idx !== i))}
            >
              <X className="h-3 w-3" />
            </Button>
          </div>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => onChange([...rows, emptyPortRow()])}
      >
        <Plus className="mr-1 h-3 w-3" />
        Add port
      </Button>
    </div>
  );
}
