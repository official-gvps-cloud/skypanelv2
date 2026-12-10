import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { apiClient } from "@/lib/api";

export interface ReservedIpOption {
  id: string;
  address: string;
  region: string;
  status: string;
  vps_instance_id: string | null;
  platform_server_id?: string | null;
}

/** Shared cache key — `/reserved-ips` and both create wizards read the same list. */
export const RESERVED_IPS_QUERY_KEY = ["reserved-ips"] as const;

export function useReservedIps() {
  return useQuery({
    queryKey: RESERVED_IPS_QUERY_KEY,
    queryFn: () => apiClient.get<{ ips: ReservedIpOption[] }>("/reserved-ips"),
  });
}

/**
 * Reserved IPs the org can select as the primary public IPv4 for a new server
 * in `region`: active, not already bound to a VPS or an App Platform server,
 * and in the same region (Linode requires an in-region reservation).
 */
export function useAvailableReservedIps(region: string | undefined) {
  const query = useReservedIps();
  const regionKey = (region || "").trim().toLowerCase();

  const available = useMemo(
    () =>
      (query.data?.ips || []).filter(
        (ip) =>
          ip.status === "active" &&
          !ip.vps_instance_id &&
          !ip.platform_server_id &&
          ip.region.toLowerCase() === regionKey,
      ),
    [query.data?.ips, regionKey],
  );

  return { ...query, regionKey, available };
}
