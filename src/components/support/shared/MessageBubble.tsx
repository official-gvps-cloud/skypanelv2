import React from "react";
import { cn } from "@/lib/utils";
import { TicketMessage, TicketAttachment, isReopenRequestMessage, formatTicketMessage } from "@/types/support";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Copy,
  Check,
  Lock,
  ShieldCheck,
  Paperclip,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Archive,
  FileCode,
  File,
} from "lucide-react";
import { buildApiUrl } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import Markdown from "@/components/hosting/Markdown";

interface MessageBubbleProps {
  message: TicketMessage;
  isCurrentUser: boolean;
  showSenderName?: boolean;
  attachments?: TicketAttachment[];
  isAdmin?: boolean;
  /** Id of the ticket currently open — used to build attachment download URLs
   *  from the viewed ticket rather than trusting each attachment's ticket_id. */
  ticketId?: string;
  /** Admin-only: hide this message from the customer. Omitted when already private. */
  onMarkPrivate?: (replyId: string) => void;
  markingPrivate?: boolean;
}

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileIcon(mimeType?: string | null) {
  if (!mimeType) return File;
  if (mimeType.startsWith("image/")) return ImageIcon;
  if (mimeType.includes("pdf") || mimeType.includes("text") || mimeType.includes("csv")) return FileText;
  if (mimeType.includes("zip") || mimeType.includes("compressed")) return Archive;
  if (mimeType.includes("json") || mimeType.includes("xml")) return FileCode;
  return File;
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  isCurrentUser,
  showSenderName = true,
  attachments = [],
  isAdmin = false,
  ticketId,
  onMarkPrivate,
  markingPrivate = false,
}) => {
  const isReopenRequest = isReopenRequestMessage(message.message);
  const formattedMessage = formatTicketMessage(message.message);
  const { isCopied, copyToClipboard } = useCopyToClipboard();
  const canMarkPrivate = Boolean(
    isAdmin && onMarkPrivate && message.id && !message.is_internal,
  );

  const handleCopy = () => {
    copyToClipboard(formattedMessage);
    toast.success("Message copied");
  };
  
  const initials = message.sender_name
    ? message.sender_name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2)
    : "??";

  const msgAttachments = attachments.filter(
    (att) => att.reply_id === message.id || (!message.id && !att.reply_id)
  );

  return (
    <div
      className={cn(
        "flex w-full gap-3 py-2 group",
        isCurrentUser ? "flex-row-reverse" : "flex-row"
      )}
    >
      <Avatar className="h-8 w-8 mt-1 border border-border shadow-sm bg-muted">
        <AvatarFallback className="text-xs font-medium bg-muted text-muted-foreground">
          {initials}
        </AvatarFallback>
      </Avatar>

      <div className={cn("flex flex-col max-w-[80%]", isCurrentUser ? "items-end" : "items-start")}>
        {showSenderName && (
          <div className="flex items-center gap-2 mb-1 px-1">
            <span className="text-xs font-medium text-foreground/80">
              {message.sender_name}
            </span>
            {message.sender_type === "admin" && (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                <ShieldCheck className="h-3 w-3" />
                Staff
              </span>
            )}
            <span className="text-[10px] text-muted-foreground opacity-70">
              {new Date(message.created_at).toLocaleTimeString(undefined, {
                hour: "numeric",
                minute: "2-digit",
              })}
            </span>
          </div>
        )}

        <div
          className={cn(
            "rounded-lg px-4 py-3 text-sm relative space-y-2",
            isCurrentUser
              ? "bg-primary text-primary-foreground rounded-tr-sm"
              : "bg-muted/50 border border-border rounded-tl-sm text-foreground",
            isReopenRequest && "border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-100 ring-1 ring-amber-500/20",
            message.is_internal && "border-violet-500/50 bg-violet-500/10 text-violet-950 dark:text-violet-100 ring-1 ring-violet-500/20"
          )}
        >
          {message.is_internal && (
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider opacity-80 border-b border-violet-500/20 pb-1.5">
              <Lock className="h-3 w-3" />
              Internal Note (staff only)
            </div>
          )}
          {isReopenRequest && (
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider opacity-80 border-b border-amber-500/20 pb-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
              Re-open Request
            </div>
          )}
          <Markdown
            content={formattedMessage}
            invert={isCurrentUser}
            className="min-w-0 max-w-full break-words prose-p:my-1.5 prose-ul:my-1.5 prose-ol:my-1.5 prose-headings:my-1.5"
          />

          {msgAttachments.length > 0 && (
            <div className="pt-2 border-t border-current/15 space-y-1.5">
              <div className="flex items-center gap-1 text-[11px] opacity-80 font-medium">
                <Paperclip className="h-3 w-3" />
                Attachments ({msgAttachments.length})
              </div>
              <div className="flex flex-col gap-1.5">
                {msgAttachments.map((att) => {
                  const FileIcon = getFileIcon(att.mime_type);
                  // FM1: derive the path from the ticket currently being viewed
                  // (threaded in as a prop) rather than trusting att.ticket_id.
                  const effectiveTicketId = ticketId || att.ticket_id;
                  // FM2: keep the path prefix consistent with the rest of the
                  // codebase (no double /api — buildApiUrl normalizes it).
                  const base = isAdmin
                    ? `/admin/tickets/${effectiveTicketId}`
                    : `/support/tickets/${effectiveTicketId}`;
                  const downloadUrl = buildApiUrl(
                    `${base}/attachments/${att.id}`
                  );
                  return (
                    <div
                      key={att.id}
                      className={cn(
                        "flex items-center justify-between gap-2 p-2 rounded-lg text-xs transition-colors",
                        isCurrentUser
                          ? "bg-primary-foreground/10 text-primary-foreground"
                          : "bg-background/80 border border-border text-foreground"
                      )}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileIcon className="h-4 w-4 shrink-0 opacity-80" />
                        <span className="truncate font-medium">{att.file_name}</span>
                        {att.size_bytes && (
                          <span className="text-[10px] opacity-70 shrink-0">
                            ({formatBytes(att.size_bytes)})
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <a
                          href={`${downloadUrl}?disposition=inline`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
                          title="View inline"
                        >
                          <Eye className="h-3.5 w-3.5 opacity-75 hover:opacity-100" />
                        </a>
                        <a
                          href={downloadUrl}
                          download
                          className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
                          title="Download file"
                        >
                          <Download className="h-3.5 w-3.5 opacity-75 hover:opacity-100" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        
        <div className="mt-1 flex items-center gap-1 px-1 text-[10px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <span>
            {new Date(message.created_at).toLocaleDateString(undefined, {
              weekday: "short",
              month: "short",
              day: "numeric",
            })}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 px-1.5 text-[10px]"
            onClick={handleCopy}
          >
            {isCopied ? (
              <Check className="size-3" />
            ) : (
              <Copy className="size-3" />
            )}
            Copy
          </Button>
          {canMarkPrivate && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="h-6 px-1.5 text-[10px]"
              disabled={markingPrivate}
              onClick={() => onMarkPrivate?.(message.id)}
            >
              <Lock className="size-3" />
              Mark private
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};
