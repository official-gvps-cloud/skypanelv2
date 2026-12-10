import type { ComponentProps } from "react";
import { Status } from "@/components/ui/status";

type StatusVariant = NonNullable<ComponentProps<typeof Status>["variant"]>;

export const SERVER_STATUS: Record<string, { variant: StatusVariant; label: string; animated?: boolean }> = {
  provisioning: { variant: "provisioning", label: "Provisioning", animated: true },
  installing: { variant: "provisioning", label: "Installing agent", animated: true },
  booting: { variant: "provisioning", label: "Booting", animated: true },
  rebooting: { variant: "warning", label: "Rebooting", animated: true },
  ready: { variant: "running", label: "Ready" },
  degraded: { variant: "warning", label: "Degraded" },
  migrating: { variant: "warning", label: "Migrating", animated: true },
  stopped: { variant: "stopped", label: "Stopped" },
  suspended: { variant: "stopped", label: "Suspended" },
  destroyed: { variant: "offline", label: "Destroyed" },
};

const APP_STATUS: Record<string, { variant: StatusVariant; label: string; animated?: boolean }> = {
  pending: { variant: "pending", label: "Pending", animated: true },
  deploying: { variant: "provisioning", label: "Deploying", animated: true },
  running: { variant: "running", label: "Running" },
  stopped: { variant: "stopped", label: "Stopped" },
  failed: { variant: "error", label: "Failed" },
  deleted: { variant: "offline", label: "Deleted" },
};

export function platformCancelCopy(periodEnd?: string | null): string {
  if (!periodEnd) return "Cancels at period end · no refund";
  return `Cancels ${new Date(periodEnd).toLocaleDateString()} · no refund`;
}

export function PlatformServerStatus({
  status,
  agentConnected,
}: {
  status?: string | null;
  agentConnected?: boolean | null;
}) {
  const mapped = SERVER_STATUS[String(status || "")] || {
    variant: "stopped" as StatusVariant,
    label: status || "Unknown",
  };
  const readyButOffline = status === "ready" && agentConnected === false;
  const label = readyButOffline ? "Ready · agent offline" : mapped.label;
  const variant = readyButOffline ? "warning" : mapped.variant;
  return (
    <Status
      variant={variant}
      label={label}
      animated={mapped.animated}
      size="sm"
      showPing={mapped.animated}
    />
  );
}

/**
 * Cancel-at-period-end notice. The status badge always shows the real server
 * status (Ready, Installing agent, …); this chip is the dedicated surface for
 * the pending cancellation.
 */
export function PlatformCancelNotice({ periodEnd }: { periodEnd?: string | null }) {
  return (
    <span
      role="status"
      className="inline-flex shrink-0 items-center gap-1.5 border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs font-medium text-amber-700 dark:text-amber-400"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
      {platformCancelCopy(periodEnd)}
    </span>
  );
}

export function PlatformAppStatus({ status }: { status?: string | null }) {
  const mapped = APP_STATUS[String(status || "")] || {
    variant: "stopped" as StatusVariant,
    label: status || "Unknown",
  };
  return (
    <Status
      variant={mapped.variant}
      label={mapped.label}
      animated={mapped.animated}
      size="sm"
      showPing={mapped.animated}
    />
  );
}

const HEALTH_STATUS: Record<string, { variant: StatusVariant; label: string; animated?: boolean }> = {
  healthy: { variant: "running", label: "Healthy" },
  unhealthy: { variant: "error", label: "Unhealthy" },
  starting: { variant: "warning", label: "Starting", animated: true },
  none: { variant: "stopped", label: "No healthcheck defined" },
};

/** Container HEALTHCHECK state — separate from PlatformAppStatus, which only reflects the last deploy outcome. */
export function AppHealthBadge({ health }: { health?: string | null }) {
  const mapped = HEALTH_STATUS[String(health || "none")] || HEALTH_STATUS.none;
  return (
    <Status
      variant={mapped.variant}
      label={mapped.label}
      animated={mapped.animated}
      size="sm"
      showPing={mapped.animated}
    />
  );
}
