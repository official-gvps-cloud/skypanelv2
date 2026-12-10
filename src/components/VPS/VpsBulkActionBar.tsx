import { Power, PowerOff, RotateCcw, Trash2, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ButtonGroup,
  ButtonGroupSeparator,
} from "@/components/ui/button-group";
import type { VPSInstance } from "@/types/vps";

interface VpsBulkActionBarProps {
  selectedInstances: VPSInstance[];
  onAction: (action: "boot" | "shutdown" | "reboot" | "delete") => void;
  onClear: () => void;
}

// Bulk bar density adapted from @reui c-button-group-3 (count badge) +
// c-button-group-23 (separated group). Actions, disable rules, and handler
// contract are unchanged from the previous Card-based bar.
export function VpsBulkActionBar({
  selectedInstances,
  onAction,
  onClear,
}: VpsBulkActionBarProps) {
  if (selectedInstances.length === 0) return null;

  const allRunning = selectedInstances.every(
    (instance) => instance.status === "running",
  );
  const allStopped = selectedInstances.every(
    (instance) => instance.status === "stopped",
  );
  const noneRunning = selectedInstances.every(
    (instance) => instance.status !== "running",
  );

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border border-l-2 border-l-primary/40 bg-card px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <Badge variant="secondary">
        {selectedInstances.length} instance
        {selectedInstances.length > 1 ? "s" : ""} selected
      </Badge>
      <div className="flex flex-wrap items-center gap-2">
        <ButtonGroup>
          <Button
            onClick={() => onAction("boot")}
            variant="secondary"
            size="sm"
            disabled={allRunning}
          >
            <Power className="h-4 w-4" />
            Start
          </Button>
          <ButtonGroupSeparator />
          <Button
            onClick={() => onAction("shutdown")}
            variant="secondary"
            size="sm"
            disabled={allStopped}
          >
            <PowerOff className="h-4 w-4" />
            Stop
          </Button>
          <ButtonGroupSeparator />
          <Button
            onClick={() => onAction("reboot")}
            variant="secondary"
            size="sm"
            disabled={noneRunning}
          >
            <RotateCcw className="h-4 w-4" />
            Restart
          </Button>
        </ButtonGroup>
        <Button
          onClick={() => onAction("delete")}
          variant="destructive"
          size="sm"
        >
          <Trash2 className="h-4 w-4" />
          Delete
        </Button>
        <Button onClick={onClear} variant="outline" size="sm">
          <X className="h-4 w-4" />
          Clear
        </Button>
      </div>
    </div>
  );
}
