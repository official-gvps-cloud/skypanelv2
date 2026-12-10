export interface PublicPlatformPlan {
  id: string;
  name: string;
  slug: string;
  price_monthly: number;
  backup_price_monthly: number;
  vcpus: number;
  memory_mb: number;
  disk_mb: number;
  transfer_gb: number;
  specifications?: Record<string, unknown>;
}

export function platformMemoryGb(plan: Pick<PublicPlatformPlan, "memory_mb">): number {
  return plan.memory_mb > 0 ? Math.round(plan.memory_mb / 1024) : 0;
}

export function platformDiskGb(plan: Pick<PublicPlatformPlan, "disk_mb">): number {
  return plan.disk_mb > 0 ? Math.round(plan.disk_mb / 1024) : 0;
}

export function formatTransferGb(gb: number): string {
  if (!Number.isFinite(gb) || gb <= 0) return "—";
  return gb >= 1000 ? `${gb / 1000} TB` : `${gb} GB`;
}
