export interface MetricSummary {
  average: number;
  peak: number;
  last: number;
}

export interface MetricSeriesPayload {
  series?: Array<[number, number]>;
  summary?: MetricSummary | null;
  unit?: string;
}

export interface VpsMetrics {
  cpu?: MetricSeriesPayload | null;
  network?: {
    inbound?: MetricSeriesPayload | null;
    outbound?: MetricSeriesPayload | null;
  };
  io?: {
    read?: MetricSeriesPayload | null;
    swap?: MetricSeriesPayload | null;
  };
}

export interface VPSStats {
  id: string;
  name: string;
  status:
    | "running"
    | "stopped"
    | "provisioning"
    | "rebooting"
    | "restoring"
    | "backing_up"
    | "error";
  plan: string;
  location: string;
  cpu: number;
  cpuCount: number;
  /** Allocated RAM in megabytes from the plan spec — not live utilization. */
  memory: number | null;
  /** Live RAM percent when the provider exposes it. Linode stats do not. */
  memoryPercent?: number | null;
  storage: number;
  ip: string;
  hourlyRate: number;
  monthlyRate: number;
  metrics?: VpsMetrics;
}

export interface BillingStats {
  walletBalance: number;
  monthlySpend: number;
  lastPayment: {
    amount: number;
    date: string;
  };
}

export interface HostingServiceSummary {
  id: string;
  domain: string | null;
  status: string;
  planName: string | null;
  nextBillingAt: string | null;
  priceMonthly: number | null;
  trialEndsAt?: string | null;
  trialConvertedAt?: string | null;
  cancelledAt?: string | null;
  errorReason?: string | null;
  displayStatus?: string | null;
  statusLabel?: string | null;
  isEnded?: boolean;
}

export interface ActivityItem {
  id: string;
  type: "vps" | "billing" | "support" | "activity";
  message: string;
  timestamp: string;
  status: "success" | "warning" | "error" | "info";
}

export interface DashboardHeroStats {
  running: number;
  flagged: number;
  averageCpu: number | null;
}
