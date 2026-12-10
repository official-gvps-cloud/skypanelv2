import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

export function TerminalRule({ className }: { className?: string }) {
  return <Separator className={cn("my-4", className)} />;
}

export default TerminalRule;
