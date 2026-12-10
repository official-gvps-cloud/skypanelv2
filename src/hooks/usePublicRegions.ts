import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { apiClient } from "@/lib/api";

export interface PublicRegion {
  id: string;
  label: string;
  country: string;
  status: string;
  site_type: string;
  displayLabel?: string;
  displayCountry?: string;
  capabilities?: string[];
}

export const publicRegionsKeys = {
  all: ["public-regions"] as const,
};

export function usePublicRegions() {
  return useQuery({
    queryKey: publicRegionsKeys.all,
    queryFn: async () => {
      const json = await apiClient.get<{
        success?: boolean;
        regions?: PublicRegion[];
        error?: string;
      }>("/pricing/public-regions");
      if (!json.success || !Array.isArray(json.regions)) {
        throw new Error(json.error || "Failed to load regions");
      }
      return json.regions;
    },
    staleTime: 10 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
}
