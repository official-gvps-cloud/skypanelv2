import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  FirewallRulesEditor,
  countRules,
  labelError,
  MAX_FIREWALL_RULES,
} from "@/components/firewalls/FirewallRulesEditor";
import {
  useCreateFirewall,
  useFirewallTargets,
  type CreateFirewallPayload,
  type FirewallRuleset,
  type FirewallTarget,
} from "@/hooks/useFirewalls";
import { toast } from "@/lib/toast";

type CreateFirewallDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vpsEnabled: boolean;
  platformEnabled: boolean;
};

function devicePayload(target: FirewallTarget) {
  if (target.kind === "platform" && target.platformServerId) {
    return { type: "platform" as const, id: target.platformServerId };
  }
  return { type: "vps" as const, id: target.id };
}

export function CreateFirewallDialog({
  open,
  onOpenChange,
  vpsEnabled,
  platformEnabled,
}: CreateFirewallDialogProps) {
  const navigate = useNavigate();
  const createMutation = useCreateFirewall();
  const targetsQuery = useFirewallTargets(vpsEnabled, platformEnabled);
  const targets = targetsQuery.data ?? [];

  const [label, setLabel] = useState("");
  const [rules, setRules] = useState<FirewallRuleset>({
    inbound_policy: "DROP",
    outbound_policy: "ACCEPT",
    inbound: [],
    outbound: [],
  });
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const selectableTargets = useMemo(
    () => targets.filter((t) => !t.protected),
    [targets],
  );

  const reset = () => {
    setLabel("");
    setRules({
      inbound_policy: "DROP",
      outbound_policy: "ACCEPT",
      inbound: [],
      outbound: [],
    });
    setSelected(new Set());
  };

  const toggleTarget = (targetId: string, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(targetId);
      else next.delete(targetId);
      return next;
    });
  };

  const submit = async () => {
    const err = labelError(label, "firewall");
    if (err) {
      toast.error(err);
      return;
    }
    if (countRules(rules) > MAX_FIREWALL_RULES) {
      toast.error(`A firewall may have at most ${MAX_FIREWALL_RULES} rules`);
      return;
    }

    const devices = targets
      .filter((t) => selected.has(t.id))
      .map(devicePayload);

    const payload: CreateFirewallPayload = {
      label: label.trim(),
      rules: {
        inbound_policy: rules.inbound_policy || "DROP",
        outbound_policy: rules.outbound_policy || "ACCEPT",
        inbound: rules.inbound?.length ? rules.inbound : undefined,
        outbound: rules.outbound?.length ? rules.outbound : undefined,
      },
      devices: devices.length ? devices : undefined,
    };

    try {
      const res = await createMutation.mutateAsync(payload);
      toast.success(
        devices.length
          ? "Firewall created and attached"
          : "Firewall created (unattached)",
      );
      reset();
      onOpenChange(false);
      navigate(`/firewalls/${res.firewall.id}`);
    } catch (error: any) {
      toast.error(error?.message || "Failed to create firewall");
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (createMutation.isPending) return;
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <DialogContent className="flex max-h-[85vh] min-h-0 max-w-2xl flex-col overflow-hidden sm:max-w-2xl">
        <DialogHeader className="shrink-0">
          <DialogTitle>Create firewall</DialogTitle>
          <DialogDescription>
            Create a cloud firewall with your label, policies, and rules.
            Attach VPS or App Platform servers now, or leave unattached and attach later.
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="h-[calc(85vh-11rem)] min-h-0 shrink overflow-hidden pr-3 [&_[data-slot=scroll-area-viewport]]:h-full [&_[data-slot=scroll-area-viewport]]:max-h-full">
          <div className="space-y-6 py-2 pb-2">
            <FirewallRulesEditor
              label={label}
              onLabelChange={setLabel}
              rules={rules}
              onRulesChange={setRules}
              disabled={createMutation.isPending}
            />

            <div className="space-y-3">
              <p className="text-sm font-medium">Attach to servers (optional)</p>
              {targetsQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">Loading servers…</p>
              ) : selectableTargets.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No unprotected servers available. You can still create an unattached firewall.
                </p>
              ) : (
                <div className="space-y-2 border p-3">
                  {selectableTargets.map((target) => (
                    <label
                      key={target.id}
                      className="flex cursor-pointer items-start gap-3 text-sm"
                    >
                      <Checkbox
                        checked={selected.has(target.id)}
                        disabled={createMutation.isPending}
                        onCheckedChange={(checked) =>
                          toggleTarget(target.id, checked === true)}
                      />
                      <span>
                        <span className="font-medium">{target.label}</span>
                        <span className="block text-xs text-muted-foreground">
                          {target.kind === "platform" ? "App Platform" : "VPS"} · {target.status}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
              {selected.size > 0 ? (
                <p className="text-xs text-muted-foreground">
                  {selected.size} server{selected.size === 1 ? "" : "s"} selected
                </p>
              ) : null}
            </div>
          </div>
        </ScrollArea>

        <DialogFooter className="shrink-0">
          <Button
            variant="outline"
            disabled={createMutation.isPending}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            disabled={createMutation.isPending || !label.trim()}
            onClick={() => void submit()}
          >
            {createMutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Creating…
              </>
            ) : (
              "Create firewall"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
