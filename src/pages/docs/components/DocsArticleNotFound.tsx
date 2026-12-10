import { ArrowLeft, FileSearch } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";

interface DocsArticleNotFoundProps {
  onBack: () => void;
}

export function DocsArticleNotFound({ onBack }: DocsArticleNotFoundProps) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center justify-center py-16 text-center">
      <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-[0.5rem] border border-primary/20 bg-muted">
        <FileSearch className="h-5 w-5 text-primary" />
      </span>
      <h2 className="text-lg font-semibold tracking-tight">Article not found</h2>
      <p className="mt-1.5 text-sm text-muted-foreground">
        The article you&apos;re looking for doesn&apos;t exist or has been
        removed.
      </p>
      <Button
        variant="outline"
        onClick={onBack}
        asChild
        className="mt-6 border-primary/25 text-xs"
      >
        <Link to="/docs">
          <ArrowLeft className="mr-2 h-3.5 w-3.5" />
          Back to docs
        </Link>
      </Button>
    </div>
  );
}
