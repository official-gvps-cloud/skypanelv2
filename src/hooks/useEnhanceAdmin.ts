import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";

export const linodeAdminKeys = {
  all: ["linode-admin"] as const,
  status: () => ["linode-admin", "status"] as const,
};

export function useLinodeAdminStatus() {
  return useQuery({
    queryKey: linodeAdminKeys.status(),
    queryFn: async () => {
      const res = await apiClient.get("/admin/linode/status");
      return res as {
        hardEnabled: boolean;
        envConfigured: boolean;
        missingEnv: string[];
        runtimeEnabled: boolean;
        effectiveEnabled: boolean;
      };
    },
  });
}

export const supportChatAdminKeys = {
  all: ["support-chat-admin"] as const,
  status: () => ["support-chat-admin", "status"] as const,
};

export const appPlatformAdminKeys = {
  all: ["app-platform-admin"] as const,
  status: () => ["app-platform-admin", "status"] as const,
};

export function useAppPlatformAdminStatus() {
  return useQuery({
    queryKey: appPlatformAdminKeys.status(),
    queryFn: async () => {
      const res = await apiClient.get("/admin/app-platform/status");
      return res as {
        hardEnabled: boolean;
        envConfigured: boolean;
        missingEnv: string[];
        runtimeEnabled: boolean;
        effectiveEnabled: boolean;
        github?: {
          configured: boolean;
          slug?: string | null;
        };
      };
    },
  });
}

export function useSupportChatAdminStatus() {
  return useQuery({
    queryKey: supportChatAdminKeys.status(),
    queryFn: async () => {
      const res = await apiClient.get("/admin/support-chat/status");
      return res as {
        hardEnabled: boolean;
        envConfigured: boolean;
        missingEnv: string[];
        runtimeEnabled: boolean;
        effectiveEnabled: boolean;
      };
    },
  });
}

export const enhanceAdminKeys = {
  all: ["enhance-admin"] as const,
  status: () => ["enhance-admin", "status"] as const,
  credentials: () => ["enhance-admin", "credentials"] as const,
  plans: () => ["enhance-admin", "plans"] as const,
  subscriptions: (options?: { page?: number; limit?: number; status?: string }) =>
    ["enhance-admin", "subscriptions", options ?? {}] as const,
  subscriptionHealth: () => ["enhance-admin", "subscriptions", "health"] as const,
};

export function useEnhanceAdminStatus() {
  return useQuery({
    queryKey: enhanceAdminKeys.status(),
    queryFn: async () => {
      const res = await apiClient.get("/admin/enhance/status");
      return res as any;
    },
  });
}

export interface EnhanceCredentialsInfo {
  apiUrl: string | null;
  apiKeySet: boolean;
  source: "database" | "environment" | "none";
}

export function useEnhanceAdminCredentials() {
  return useQuery({
    queryKey: enhanceAdminKeys.credentials(),
    queryFn: async () => apiClient.get<EnhanceCredentialsInfo>("/admin/enhance/credentials"),
  });
}

export function useEnhanceAdminPlans() {
  return useQuery({
    queryKey: enhanceAdminKeys.plans(),
    queryFn: async () => {
      const res = await apiClient.get("/admin/enhance/plans");
      return res as { plans: any[] };
    },
  });
}

export function useEnhanceAdminSubscriptions(options?: {
  page?: number;
  limit?: number;
  status?: string;
}) {
  const { page = 1, limit = 10, status } = options ?? {};
  return useQuery({
    queryKey: enhanceAdminKeys.subscriptions({ page, limit, status }),
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", String(limit));
      if (status === "attention") {
        params.set("attention", "true");
      } else if (status && status !== "all") {
        params.set("status", status);
      }
      const res = await apiClient.get(`/admin/enhance/subscriptions?${params}`);
      return res as {
        subscriptions: any[];
        pagination: { total: number; page: number; limit: number; offset: number; totalPages: number };
      };
    },
  });
}

export interface EnhanceSubscriptionHealth {
  active: number;
  suspended: number;
  cancelled: number;
  error: number;
  provisioning: number;
  missing_on_enhance: number;
  needs_attention: number;
}

export function useEnhanceAdminSubscriptionHealth() {
  return useQuery({
    queryKey: enhanceAdminKeys.subscriptionHealth(),
    queryFn: async () =>
      apiClient.get<EnhanceSubscriptionHealth>("/admin/enhance/subscriptions/health"),
  });
}
