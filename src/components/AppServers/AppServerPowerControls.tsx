import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { platformKeys } from "@/hooks/usePlatform";
import { Button } from "@/components/ui/button";
import { ConfirmationDialog } from "@/components/admin/ConfirmationDialog";

type PowerAction = "boot" | "shutdown" | "reboot";

function canPower(status?: string | null) {
  const busy = ["provisioning", "installing", "booting", "rebooting", "migrating", "destroyed", "suspended"].includes(String(status || ""));
  return {
    busy,
    boot: status === "stopped",
    shutdown: status === "ready" || status === "degraded",
    reboot: status === "ready" || status === "degraded",
  };
}

export function AppServerPowerControls({
  server,
  onChanged,
}: {
  server: { id: string; status?: string | null };
  onChanged?: () => void;
}) {
  const qc = useQueryClient();
  const [busyAction, setBusyAction] = useState<PowerAction | null>(null);
  const [confirm, setConfirm] = useState<Exclude<PowerAction, "boot"> | null>(null);
  const gates = canPower(server.status);
  const inFlight = Boolean(busyAction);

  const invalidate = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: platformKeys.server(server.id) }),
      qc.invalidateQueries({ queryKey: platformKeys.servers() }),
    ]);
    onChanged?.();
  };

  const run = async (action: PowerAction) => {
    if (inFlight) return;
    setBusyAction(action);
    const label = action === "boot" ? "Power on" : action === "shutdown" ? "Power off" : "Reboot";
    try {
      const request = apiClient.post(`/platform/servers/${server.id}/${action}`, {});
      if (action === "boot") {
        await toast.promise(request, {
          loading: "Powering on…",
          success: "Power on requested. The agent reconnects when the host is up.",
          error: (err: any) => err?.message || "Power on failed",
        });
      } else {
        await request;
        toast.success(
          action === "shutdown"
            ? "Power off requested"
            : "Reboot requested — the agent reconnects when the server is back up",
        );
      }
      setConfirm(null);
      await invalidate();
    } catch (error: any) {
      if (action !== "boot") toast.error(error?.message || `${label} failed`);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={gates.busy || inFlight || !gates.boot}
          onClick={() => void run("boot")}
        >
          {busyAction === "boot" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Power on
        </Button>
        <Button
          variant="outline"
          disabled={gates.busy || inFlight || !gates.shutdown}
          onClick={() => setConfirm("shutdown")}
        >
          {busyAction === "shutdown" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Power off
        </Button>
        <Button
          variant="outline"
          disabled={gates.busy || inFlight || !gates.reboot}
          onClick={() => setConfirm("reboot")}
        >
          {busyAction === "reboot" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Reboot
        </Button>
      </div>
      <ConfirmationDialog
        isOpen={confirm === "shutdown"}
        onClose={() => {
          if (!inFlight) setConfirm(null);
        }}
        title="Power off this server?"
        description="Apps go offline. The monthly period still bills. This is not cancel."
        confirmText={busyAction === "shutdown" ? "Powering off…" : "Power off"}
        variant="warning"
        onConfirm={() => void run("shutdown")}
        isLoading={busyAction === "shutdown"}
      />
      <ConfirmationDialog
        isOpen={confirm === "reboot"}
        onClose={() => {
          if (!inFlight) setConfirm(null);
        }}
        title="Reboot this server?"
        description="Apps bounce and the agent reconnects. The monthly period still bills."
        confirmText={busyAction === "reboot" ? "Rebooting…" : "Reboot"}
        variant="warning"
        onConfirm={() => void run("reboot")}
        isLoading={busyAction === "reboot"}
      />
    </>
  );
}
