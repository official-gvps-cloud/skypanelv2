import { Check, Loader2 } from "lucide-react";
import { Progress } from "@/components/ui/progress";

export interface ProvisionTimelineStep {
  label: string;
  done: boolean;
  timestamp?: string | null;
}

function formatTimestamp(value?: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleTimeString();
}

export function platformProvisionSteps(server: any): ProvisionTimelineStep[] {
  return [
    {
      label: "Server created",
      done: Boolean(server?.provisioned || server?.provider_instance_id),
      timestamp: server?.created_at ?? null,
    },
    {
      label: "Agent installing",
      done: ["installing", "ready", "degraded"].includes(server?.status) || Boolean(server?.agent_enrolled_at),
    },
    {
      label: "Agent enrolled",
      done: Boolean(server?.agent_enrolled_at),
      timestamp: server?.agent_enrolled_at ?? null,
    },
    {
      label: "Ready for deploys",
      done: server?.status === "ready" || server?.status === "degraded",
    },
  ];
}

/**
 * Provision progress: the 4-step timeline plus a tracker bar. Shared by the
 * provisioning gate on the detail page and the Overview tab. The first
 * not-yet-done step is the active one (spinner); done steps get a check and
 * their timestamp when we have one.
 */
export function PlatformProvisionTimeline({ server }: { server: any }) {
  const steps = platformProvisionSteps(server);
  const doneCount = steps.filter((s) => s.done).length;
  const percent = Math.round((doneCount / steps.length) * 100);
  const activeIndex = steps.findIndex((s) => !s.done);

  return (
    <div className="space-y-4">
      <Progress value={percent} className="h-1.5" />
      <div className="text-xs text-muted-foreground">{percent}% · this page updates automatically</div>
      <ol className="space-y-2">
        {steps.map((step, index) => {
          const isActive = index === activeIndex;
          return (
            <li key={step.label} className="flex items-center gap-2 text-sm">
              <span
                className={`flex size-4 shrink-0 items-center justify-center rounded-full ${
                  step.done
                    ? "bg-emerald-500 text-white"
                    : isActive
                      ? "bg-primary/15 text-primary"
                      : "bg-muted-foreground/20 text-muted-foreground/60"
                }`}
              >
                {step.done ? (
                  <Check className="h-3 w-3" />
                ) : (
                  isActive && <Loader2 className="h-2.5 w-2.5 animate-spin" />
                )}
              </span>
              <span className={step.done ? "" : isActive ? "font-medium" : "text-muted-foreground"}>
                {step.label}
              </span>
              {step.done && formatTimestamp(step.timestamp) ? (
                <span className="text-xs text-muted-foreground">{formatTimestamp(step.timestamp)}</span>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
