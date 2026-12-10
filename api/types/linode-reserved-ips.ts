/**
 * Hand-written Reserved IP types (Akamai Linode API Jul 2026).
 *
 * `npm run linode:types:sync` currently fails on a @redocly/openapi-core export
 * mismatch; the paths are documented in repo-docs/linode-openapi.json and these
 * interfaces match that patched spec until types regen works again.
 */

export interface LinodeReservedIP {
  address: string;
  gateway?: string | null;
  prefix?: number;
  public?: boolean;
  rdns?: string | null;
  region: string;
  reserved?: boolean;
  subnet_mask?: string | null;
  type?: string;
  linode_id?: number | null;
  interface_id?: number | null;
  tags?: string[];
  assigned_entity?: {
    id: number;
    label?: string;
    type?: "linode" | "nodebalancer" | string;
  } | null;
  vpc_nat_1_1?: unknown;
}

export interface LinodeReserveIPRequest {
  region: string;
  tags?: string[];
}

export interface LinodeReservedIPType {
  id: string;
  label: string;
  price: {
    hourly: number | null;
    monthly: number | null;
  };
  region_prices?: Array<{
    id: string;
    hourly: number | null;
    monthly: number | null;
  }>;
  transfer?: number;
}

export interface LinodePaginated<T> {
  data: T[];
  page: number;
  pages: number;
  results: number;
}
