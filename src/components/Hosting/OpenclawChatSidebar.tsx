import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Eraser, MessageSquare, Pencil, Plus, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface ChatSessionMeta {
  key: string;
  title: string;
  updatedAt?: number;
  agentId?: string;
}

interface OpenclawChatSidebarProps {
  sessions: ChatSessionMeta[];
  activeKey: string | null;
  disabled?: boolean;
  onSelect: (key: string) => void;
  onNew: () => void;
  onRename: (key: string, title: string) => void;
  onReset: (key: string) => void;
  onDelete: (key: string) => void;
}

function relativeTime(ts?: number): string {
  if (!ts) return "";
  const diff = Date.now() - ts;
  if (diff < 60_000) return "now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`;
  return `${Math.floor(diff / 86_400_000)}d`;
}

/** Session list rail for the OpenClaw chat: select, create, rename, reset, delete. */
export default function OpenclawChatSidebar({
  sessions,
  activeKey,
  disabled,
  onSelect,
  onNew,
  onRename,
  onReset,
  onDelete,
}: OpenclawChatSidebarProps) {
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const editRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingKey) editRef.current?.focus();
  }, [editingKey]);

  const commitRename = useCallback(() => {
    if (editingKey && editValue.trim()) {
      onRename(editingKey, editValue.trim());
    }
    setEditingKey(null);
  }, [editingKey, editValue, onRename]);

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border/80 px-3 py-2">
        <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
          Chats
        </span>
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2"
          onClick={onNew}
          disabled={disabled}
          title="New chat"
        >
          <Plus className="h-3.5 w-3.5" />
        </Button>
      </div>
      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto p-1.5 space-y-0.5",
          "[scrollbar-width:thin]",
          "[&::-webkit-scrollbar]:w-1.5",
          "[&::-webkit-scrollbar-thumb]:rounded-full",
          "[&::-webkit-scrollbar-thumb]:bg-muted-foreground/25",
        )}
      >
        {sessions.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 px-3 py-8 text-center text-xs text-muted-foreground">
            <MessageSquare className="h-6 w-6 text-muted-foreground/30" />
            No chats yet
          </div>
        ) : (
          sessions.map((s) => {
            const isActive = s.key === activeKey;
            const isEditing = s.key === editingKey;
            return (
              <div
                key={s.key}
                className={cn(
                  "group relative rounded-sm border border-transparent",
                  isActive ? "bg-primary/10 border-primary/25" : "hover:bg-muted/50",
                )}
              >
                {isEditing ? (
                  <div className="flex items-center gap-1 p-1.5">
                    <Input
                      ref={editRef}
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitRename();
                        if (e.key === "Escape") setEditingKey(null);
                      }}
                      className="h-7 flex-1 text-xs font-mono"
                    />
                    <button
                      type="button"
                      className="text-primary hover:text-primary/80"
                      onClick={commitRename}
                      aria-label="Save name"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() => setEditingKey(null)}
                      aria-label="Cancel rename"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 px-2 py-1.5 text-left"
                      onClick={() => onSelect(s.key)}
                    >
                      <span className="min-w-0 flex-1 truncate text-xs font-mono text-foreground">
                        {s.title || "New chat"}
                      </span>
                      <span className="shrink-0 text-[10px] font-mono text-muted-foreground group-hover:opacity-0">
                        {relativeTime(s.updatedAt)}
                      </span>
                    </button>
                    <div className="absolute right-1 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 group-hover:flex bg-gradient-to-l from-card via-card to-transparent pl-3">
                      <button
                        type="button"
                        className="rounded-sm p-1 text-muted-foreground hover:text-foreground"
                        title="Rename"
                        onClick={() => {
                          setEditingKey(s.key);
                          setEditValue(s.title);
                        }}
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        className="rounded-sm p-1 text-muted-foreground hover:text-foreground"
                        title="Clear conversation"
                        onClick={() => onReset(s.key)}
                      >
                        <Eraser className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        className="rounded-sm p-1 text-muted-foreground hover:text-destructive"
                        title="Delete chat"
                        onClick={() => onDelete(s.key)}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
