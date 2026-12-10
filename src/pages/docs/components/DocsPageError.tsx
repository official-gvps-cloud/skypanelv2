import { AlertCircle } from "lucide-react";

interface DocsPageErrorProps {
  message: string;
}

export function DocsPageError({ message }: DocsPageErrorProps) {
  return (
    <div className="rounded-sm border border-destructive/50 bg-destructive/5 p-4">
      <div className="flex items-start gap-3 text-destructive">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="text-sm font-medium">Failed to load documentation</p>
          <p className="mt-0.5 text-xs">{message}</p>
        </div>
      </div>
    </div>
  );
}
