/**
 * ActiveContextBand — unique focal strip for /organizations.
 * Shows the active org context plus quick chips for other memberships.
 */

import { Building2, CheckCircle2, ChevronRight } from "lucide-react";

import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import {
  Frame,
  FramePanel,
} from "@/components/shared/frame";
import { cn } from "@/lib/utils";
import type { OrganizationWithStats } from "@/types/organizations";

export interface ActiveContextBandProps {
  organizations: OrganizationWithStats[];
  activeOrganizationId?: string | null;
  onOrganizationClick: (orgId: string) => void;
  onSwitchOrganization: (orgId: string) => void;
}

function roleVariant(
  role: string,
): React.ComponentProps<typeof Badge>["variant"] {
  switch (role.toLowerCase()) {
    case "owner":
      return "default";
    case "admin":
      return "secondary";
    default:
      return "outline";
  }
}

export function ActiveContextBand({
  organizations,
  activeOrganizationId,
  onOrganizationClick,
  onSwitchOrganization,
}: ActiveContextBandProps) {
  const active = organizations.find((org) => org.id === activeOrganizationId);
  const others = organizations.filter((org) => org.id !== activeOrganizationId);

  return (
    <Frame className="w-full border-l-2 border-l-primary/40" dense>
      <FramePanel className="p-0 shadow-none">
        <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              Active context
            </p>
            {active ? (
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Building2 className="size-4 shrink-0 text-primary" aria-hidden />
                <span className="truncate text-base font-semibold tracking-tight">
                  {active.name}
                </span>
                <Badge variant={roleVariant(active.member_role)}>
                  {active.member_role}
                </Badge>
                <Badge variant="success-light" className="font-normal">
                  <CheckCircle2 className="mr-1 size-3" aria-hidden />
                  Active
                </Badge>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                No active organization selected
              </p>
            )}
          </div>

          {active && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => onOrganizationClick(active.id)}
            >
              Open workspace
              <ChevronRight className="ml-1 size-4" aria-hidden />
            </Button>
          )}
        </div>

        {others.length > 0 && (
          <div className="border-t border-border/60 px-4 py-2.5">
            <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              Switch membership
            </p>
            <div className="-mx-1 flex gap-1.5 overflow-x-auto pb-0.5">
              {others.map((org) => (
                <button
                  key={org.id}
                  type="button"
                  onClick={() => onSwitchOrganization(org.id)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border/70 bg-muted/40 px-2.5 py-1.5",
                    "text-xs font-medium text-foreground transition-colors duration-200",
                    "hover:border-primary/40 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  )}
                >
                  <span className="max-w-[10rem] truncate">{org.name}</span>
                  <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                    {org.member_role}
                  </Badge>
                </button>
              ))}
            </div>
          </div>
        )}
      </FramePanel>
    </Frame>
  );
}
