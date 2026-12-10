import { Clock, FileText } from "lucide-react";

import {
  estimateReadingTime,
  formatRelativeDate,
} from "../lib/docsContent";
import type { DocumentationArticleWithFiles } from "@/types/documentation";

interface DocsArticleMetaProps {
  article: DocumentationArticleWithFiles;
  className?: string;
}

export function DocsArticleMeta({ article, className }: DocsArticleMetaProps) {
  const readingMinutes = estimateReadingTime(article.content);
  const updatedLabel = formatRelativeDate(article.updated_at);

  return (
    <div
      className={
        "flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground " +
        (className ?? "")
      }
    >
      <span className="flex items-center gap-1.5">
        <FileText className="h-3.5 w-3.5 text-primary" />
        {readingMinutes} min read
      </span>
      {updatedLabel ? (
        <span className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-primary" />
          Updated {updatedLabel}
        </span>
      ) : null}
    </div>
  );
}
