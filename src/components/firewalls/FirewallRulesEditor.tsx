import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { FirewallRule, FirewallRuleset } from "@/hooks/useFirewalls";

export const RULE_LABEL_RE = /^[a-zA-Z]((?![_-]{2})[a-zA-Z0-9-_])+$/;
export const FIREWALL_LABEL_RE = RULE_LABEL_RE;
export const MAX_FIREWALL_RULES = 25;

export const DEFAULT_INBOUND_PRESETS: FirewallRule[] = [
  { protocol: "TCP", ports: "22", action: "ACCEPT", label: "ssh", addresses: { ipv4: ["0.0.0.0/0"], ipv6: ["::/0"] } },
  { protocol: "TCP", ports: "80", action: "ACCEPT", label: "http", addresses: { ipv4: ["0.0.0.0/0"], ipv6: ["::/0"] } },
  { protocol: "TCP", ports: "443", action: "ACCEPT", label: "https", addresses: { ipv4: ["0.0.0.0/0"], ipv6: ["::/0"] } },
];

export function emptyRule(): FirewallRule {
  return {
    protocol: "TCP",
    ports: "",
    action: "ACCEPT",
    label: "",
    addresses: { ipv4: ["0.0.0.0/0"], ipv6: ["::/0"] },
  };
}

export function labelError(value: string, kind: "firewall" | "rule" = "rule"): string | null {
  const label = value.trim();
  if (!label) return kind === "firewall" ? "Label is required" : null;
  if (label.length < 3 || label.length > 32) return "Label must be 3–32 characters";
  if (!RULE_LABEL_RE.test(label)) {
    return "Label must start with a letter and use only letters, numbers, hyphens, or underscores";
  }
  return null;
}

export function countRules(rules: FirewallRuleset): number {
  return (rules.inbound?.length ?? 0) + (rules.outbound?.length ?? 0);
}

type RuleListProps = {
  title: string;
  rules: FirewallRule[];
  onChange: (rules: FirewallRule[]) => void;
  disabled?: boolean;
};

function RuleListEditor({ title, rules, onChange, disabled }: RuleListProps) {
  const updateRule = (index: number, field: keyof FirewallRule, value: unknown) => {
    onChange(
      rules.map((rule, i) => (i === index ? { ...rule, [field]: value } : rule)),
    );
  };

  const updateAddresses = (index: number, field: "ipv4" | "ipv6", value: string) => {
    const addrs = value.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
    onChange(
      rules.map((rule, i) =>
        i === index
          ? { ...rule, addresses: { ...rule.addresses, [field]: addrs } }
          : rule,
      ),
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label>{title}</Label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => onChange([...rules, emptyRule()])}
        >
          <Plus className="mr-1 h-3 w-3" />
          Add rule
        </Button>
      </div>
      {rules.length === 0 ? (
        <p className="text-xs text-muted-foreground">No rules — default policy applies.</p>
      ) : null}
      {rules.map((rule, idx) => (
        <div key={idx} className="space-y-2 border p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Rule {idx + 1}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-destructive"
              disabled={disabled}
              onClick={() => onChange(rules.filter((_, i) => i !== idx))}
            >
              Remove
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <Select
              value={rule.protocol || "TCP"}
              onValueChange={(v) => updateRule(idx, "protocol", v)}
              disabled={disabled}
            >
              <SelectTrigger className="h-8">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="TCP">TCP</SelectItem>
                <SelectItem value="UDP">UDP</SelectItem>
                <SelectItem value="ICMP">ICMP</SelectItem>
                <SelectItem value="IPENCAP">IPENCAP</SelectItem>
              </SelectContent>
            </Select>
            <Input
              className="h-8"
              placeholder="Ports (e.g. 22, 80-443)"
              value={rule.ports ?? ""}
              disabled={disabled}
              onChange={(e) => updateRule(idx, "ports", e.target.value)}
            />
            <Select
              value={rule.action || "ACCEPT"}
              onValueChange={(v) => updateRule(idx, "action", v)}
              disabled={disabled}
            >
              <SelectTrigger className="h-8">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ACCEPT">ACCEPT</SelectItem>
                <SelectItem value="DROP">DROP</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              className="h-8"
              placeholder="IPv4 (comma-separated)"
              value={(rule.addresses?.ipv4 ?? []).join(", ")}
              disabled={disabled}
              onChange={(e) => updateAddresses(idx, "ipv4", e.target.value)}
            />
            <Input
              className="h-8"
              placeholder="IPv6 (comma-separated)"
              value={(rule.addresses?.ipv6 ?? []).join(", ")}
              disabled={disabled}
              onChange={(e) => updateAddresses(idx, "ipv6", e.target.value)}
            />
          </div>
          <Input
            className="h-8"
            placeholder="Rule label (optional)"
            value={rule.label ?? ""}
            disabled={disabled}
            onChange={(e) => updateRule(idx, "label", e.target.value)}
          />
        </div>
      ))}
    </div>
  );
}

type FirewallRulesEditorProps = {
  label: string;
  onLabelChange: (value: string) => void;
  rules: FirewallRuleset;
  onRulesChange: (rules: FirewallRuleset) => void;
  showLabel?: boolean;
  disabled?: boolean;
};

export function FirewallRulesEditor({
  label,
  onLabelChange,
  rules,
  onRulesChange,
  showLabel = true,
  disabled,
}: FirewallRulesEditorProps) {
  const addDefaults = () => {
    const inbound = [...(rules.inbound ?? [])];
    for (const preset of DEFAULT_INBOUND_PRESETS) {
      const port = preset.ports;
      const exists = inbound.some(
        (r) =>
          String(r.action).toUpperCase() === "ACCEPT"
          && String(r.protocol).toUpperCase() === "TCP"
          && String(r.ports || "").split(",").map((p) => p.trim()).includes(String(port)),
      );
      if (!exists) inbound.push({ ...preset });
    }
    onRulesChange({ ...rules, inbound });
  };

  return (
    <div className="space-y-4">
      {showLabel ? (
        <div className="space-y-2">
          <Label htmlFor="fw-label">Label</Label>
          <Input
            id="fw-label"
            placeholder="my-firewall"
            value={label}
            disabled={disabled}
            onChange={(e) => onLabelChange(e.target.value)}
          />
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label>Inbound policy</Label>
          <Select
            value={rules.inbound_policy || "DROP"}
            onValueChange={(v) =>
              onRulesChange({ ...rules, inbound_policy: v as "ACCEPT" | "DROP" })}
            disabled={disabled}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ACCEPT">ACCEPT</SelectItem>
              <SelectItem value="DROP">DROP</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Outbound policy</Label>
          <Select
            value={rules.outbound_policy || "ACCEPT"}
            onValueChange={(v) =>
              onRulesChange({ ...rules, outbound_policy: v as "ACCEPT" | "DROP" })}
            disabled={disabled}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ACCEPT">ACCEPT</SelectItem>
              <SelectItem value="DROP">DROP</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={addDefaults}>
          Add SSH / HTTP / HTTPS defaults
        </Button>
        <span className="self-center text-xs text-muted-foreground">
          {countRules(rules)} / {MAX_FIREWALL_RULES} rules
        </span>
      </div>

      <RuleListEditor
        title="Inbound rules (optional)"
        rules={rules.inbound ?? []}
        disabled={disabled}
        onChange={(inbound) => onRulesChange({ ...rules, inbound })}
      />
      <RuleListEditor
        title="Outbound rules (optional)"
        rules={rules.outbound ?? []}
        disabled={disabled}
        onChange={(outbound) => onRulesChange({ ...rules, outbound })}
      />
    </div>
  );
}
