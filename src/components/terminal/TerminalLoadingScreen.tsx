import { useEffect } from "react";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";

interface TerminalLoadingScreenProps {
  className?: string;
  label?: string;
  onBootComplete?: () => void;
}

export function TerminalLoadingScreen({
  className,
  label = "Loading…",
  onBootComplete,
}: TerminalLoadingScreenProps) {
  useEffect(() => {
    onBootComplete?.();
  }, [onBootComplete]);

  return (
    <div className={cn("flex min-h-[40vh] flex-col items-center justify-center gap-3", className)}>
      <Spinner className="size-6" />
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
}

export default TerminalLoadingScreen;
