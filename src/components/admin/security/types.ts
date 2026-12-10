import type { RateLimitOverrideSummary } from "@/components/admin/rate-limit-monitoring/types";

export interface RecentIp {
  ip: string;
  lastSeen: string;
  count: number;
  sources: string[];
}

export interface AccountSearchResult {
  id: string;
  email: string;
  name: string | null;
  role: string;
  createdAt: string | null;
  recentIps: RecentIp[];
  activeOverride: RateLimitOverrideSummary | null;
}

export interface AccountOverrideForm {
  userId: string;
  email: string;
  maxRequests: number;
  windowMinutes: number;
  reason: string;
  expiresAt: string;
}

export interface IpActivityRow {
  ip: string;
  firstSeen: string | null;
  lastSeen: string | null;
  totalEvents: number;
  activityCount: number;
  loginCount: number;
  failedLoginCount: number;
  fraudCheckCount: number;
  rateLimitCount: number;
  eventTypes: string[];
  lastUserAgent: string | null;
  users: Array<{ id: string; email: string; name: string }>;
  ipRuleStatus: "none" | "blocked" | "trusted";
}

export interface IpEventRow {
  id: string;
  eventType: string;
  message: string | null;
  status: string;
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
  ipAddress: string;
  userAgent: string | null;
  metadata: Record<string, unknown>;
  createdAt: string | null;
}
