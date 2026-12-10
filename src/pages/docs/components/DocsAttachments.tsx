import { Download, FileText, Paperclip } from "lucide-react";

import { formatFileSize } from "../lib/docsContent";

interface DocFile {
  id: number | string;
  filename: string;
  file_size: number;
}

interface DocsAttachmentsProps {
  files: DocFile[] | undefined | null;
  className?: string;
}

export function DocsAttachments({ files, className }: DocsAttachmentsProps) {
  if (!files || files.length === 0) return null;

  return (
    <section
      aria-labelledby="docs-attachments-heading"
      className={"mt-8 space-y-3 " + (className ?? "")}
    >
      <h3
        id="docs-attachments-heading"
        className="flex items-center gap-2 font-mono text-sm font-semibold text-foreground"
      >
        <Paperclip className="h-3.5 w-3.5 text-primary" />
        Attachments
      </h3>
      <ul className="space-y-2">
        {files.map((file) => (
          <li key={file.id}>
            <a
              href={`/api/documentation/files/${file.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-3 rounded-sm border border-border/60 bg-card/40 p-3 transition-colors hover:border-primary/30"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-border bg-muted">
                <FileText className="h-3.5 w-3.5 text-muted-foreground" />
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground group-hover:text-primary">
                {file.filename}
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                {formatFileSize(file.file_size)}
              </span>
              <Download className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-primary" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
