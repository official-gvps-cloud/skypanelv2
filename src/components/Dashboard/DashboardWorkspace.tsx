import {
  Frame,
  FrameDescription,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/shared/frame";

/** Fallback when the org cannot view VPS or hosting products. */
export function DashboardWorkspace() {
  return (
    <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
      <FrameHeader>
        <FrameTitle>Workspace</FrameTitle>
        <FrameDescription>
          Use billing, support, organizations, notes, and activity tools from this
          workspace.
        </FrameDescription>
      </FrameHeader>
      <FramePanel>
        <p className="text-sm text-muted-foreground">
          Product panes appear here when VPS or hosting access is available for
          your organization.
        </p>
      </FramePanel>
    </Frame>
  );
}
