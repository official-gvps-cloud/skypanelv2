import { Spinner } from "@/components/ui/spinner";

export function ImpersonationLoadingOverlay(_props: {
  lines?: { text: string; status?: string }[];
  targetUser?: unknown;
  progress?: number;
  message?: string;
}) {
  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-background/80 backdrop-blur-sm">
      <div className="flex flex-col items-center gap-3">
        <Spinner className="size-6" />
        <p className="text-sm text-muted-foreground">
          {_props.message || "Switching session…"}
        </p>
      </div>
    </div>
  );
}

export default ImpersonationLoadingOverlay;
