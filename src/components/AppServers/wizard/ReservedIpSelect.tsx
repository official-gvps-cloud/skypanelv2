import { useEffect } from "react";
import { Link } from "react-router-dom";

import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAvailableReservedIps } from "@/hooks/useReservedIps";

const AUTO_IPV4 = "__auto__";

interface ReservedIpSelectProps {
  region: string;
  /** Empty string = automatic assignment. */
  value: string;
  onChange: (reservedIpId: string) => void;
}

/**
 * Same create-time contract as the VPS picker: the address must be an active,
 * unbound reservation in the server's region. Linode assigns it as the primary
 * public IPv4 at create — it cannot be attached afterwards.
 */
export function ReservedIpSelect({
  region,
  value,
  onChange,
}: ReservedIpSelectProps) {
  const { available, isLoading, isError } = useAvailableReservedIps(region);

  // Drop a selection that stopped being valid (region changed, someone else
  // claimed it, list refreshed).
  useEffect(() => {
    if (!value) return;
    if (!available.some((ip) => ip.id === value)) onChange("");
  }, [available, value, onChange]);

  const hasRegion = Boolean(region);

  return (
    <div className="space-y-2">
      <Label className="text-sm font-medium">Public IPv4</Label>
      <Select
        value={value || AUTO_IPV4}
        onValueChange={(next) => onChange(next === AUTO_IPV4 ? "" : next)}
        disabled={!hasRegion}
      >
        <SelectTrigger>
          <SelectValue
            placeholder={hasRegion ? "Select public IPv4" : "Select a region first"}
          />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={AUTO_IPV4}>Automatic (ephemeral)</SelectItem>
          {available.map((ip) => (
            <SelectItem key={ip.id} value={ip.id}>
              {ip.address} (reserved)
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <p className="text-xs text-muted-foreground">
        {isLoading ? (
          "Loading your reserved IPs…"
        ) : isError ? (
          "Could not load your reserved IPs — automatic assignment still works."
        ) : hasRegion && available.length === 0 ? (
          <>
            No unused reserved IPs in this region.{" "}
            <Link
              to="/reserved-ips"
              className="text-primary underline underline-offset-2"
            >
              Reserve one
            </Link>{" "}
            first, then come back.
          </>
        ) : (
          "Keep the same address across rebuilds by using a reserved IP, or let one be assigned automatically."
        )}
      </p>

      {available.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          Reserved IPs bill hourly from your <strong>main</strong> wallet, separate
          from the monthly App Platform charge.
        </p>
      ) : null}
    </div>
  );
}
