import { useCallback, useState } from "react";
import {
  Loader2,
  Square,
  Bot,
  User,
  RefreshCw,
  AlertCircle,
  Copy,
  Check,
  Cpu,
  X,
  ArrowUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  selectItems,
} from "@/components/ui/select";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Marker, MarkerContent } from "@/components/ui/marker";
import { Message, MessageAvatar, MessageContent, MessageFooter } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { Textarea } from "@/components/ui/textarea";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import { BRAND_NAME } from "@/lib/brand";
import Markdown from "./Markdown";
import OpenclawChatSidebar from "./OpenclawChatSidebar";
import {
  useOpenclawChat,
  type ChatMessage,
  type ConnState,
  type MessageUsage,
} from "@/hooks/useOpenclawChat";

interface OpenclawChatProps {
  subscriptionId: string;
  /** When true, the chat fills its parent (used inside the fullscreen popup). */
  fullscreen?: boolean;
  /**
   * When provided, a themed Close button is rendered in the header action row
   * (used by the fullscreen popup, which hides Radix's stock corner button).
   */
  onClose?: () => void;
}

/**
 * OpenClaw chat surface backed by the SkyPanel WS bridge
 * (api/services/openclawChatBridge.ts). Visual shell follows @7ovr/ai-chat-3
 * (MessageScroller / Message / Bubble / Marker + textarea composer).
 */
export default function OpenclawChat({
  subscriptionId,
  fullscreen = false,
  onClose,
}: OpenclawChatProps) {
  const chat = useOpenclawChat(subscriptionId);
  const {
    connState,
    error,
    gatewayMessage,
    reconnect,
    sessions,
    activeKey,
    setActiveKey,
    newChat,
    rename,
    reset,
    deleteSession,
    messages,
    historyLoading,
    agents,
    agentId,
    setAgentId,
    models,
    modelsAvailable,
    activeModelId,
    setModelId,
    input,
    setInput,
    send,
    stop,
  } = chat;

  const stateLabel: Record<ConnState, string> = {
    connecting: "Connecting…",
    pairing: "Pairing device…",
    ready: "Connected",
    streaming: "Generating…",
    error: "Error",
    closed: "Disconnected",
  };
  const stateVariant: Record<ConnState, "outline" | "busy" | "ok" | "fail"> = {
    connecting: "busy",
    pairing: "busy",
    ready: "ok",
    streaming: "busy",
    error: "fail",
    closed: "outline",
  };

  const activeSession = sessions.find((s) => s.key === activeKey) ?? null;
  const canSend =
    !!input.trim() && connState !== "connecting" && connState !== "pairing" && connState !== "streaming";

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    send();
  };

  return (
    <div
      className={cn(
        "flex min-h-0 w-full flex-col rounded-lg border border-border bg-card text-card-foreground shadow-none",
        fullscreen ? "h-full min-h-0 flex-1" : "h-[560px] min-h-[400px]",
      )}
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Bot className="size-4" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="truncate text-sm font-semibold leading-none tracking-tight">
              OpenClaw Chat
            </h2>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span
                className={cn(
                  "inline-block size-1.5 rounded-full",
                  connState === "ready" || connState === "streaming"
                    ? "bg-primary"
                    : connState === "error"
                      ? "bg-destructive"
                      : "bg-muted-foreground/50",
                )}
              />
              {stateLabel[connState]}
            </span>
          </div>
        </div>
        {onClose && (
          <Button
            variant="outline"
            size="icon"
            className="size-8"
            onClick={onClose}
            title="Close"
            aria-label="Close"
          >
            <X />
          </Button>
        )}
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Session sidebar (collapses to the header dropdown on small screens) */}
        <div className="hidden w-56 shrink-0 border-r border-border/80 sm:block">
          <OpenclawChatSidebar
            sessions={sessions}
            activeKey={activeKey}
            disabled={connState === "connecting" || connState === "pairing"}
            onSelect={setActiveKey}
            onNew={newChat}
            onRename={rename}
            onReset={reset}
            onDelete={deleteSession}
          />
        </div>

        {/* Main pane */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Header: agent + model + (mobile) session picker + status */}
          <div className="flex flex-wrap items-center gap-2 border-b border-border/80 bg-muted/15 px-3 py-2">
            <Select
              items={selectItems(agents, (a) => a.id, (a) => a.label)}
              value={agentId}
              onValueChange={(v) => {
                if (v) setAgentId(v);
              }}
            >
              <SelectTrigger size="sm" className="w-[150px] font-mono text-xs">
                <Bot className="size-3 shrink-0" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="start" side="bottom" sideOffset={6}>
                <SelectGroup>
                  {agents.map((a) => (
                    <SelectItem key={a.id} value={a.id} className="font-mono text-xs">
                      {a.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>

            {modelsAvailable && models.length > 0 && (
              <Select
                items={[
                  { value: "__default__", label: "Agent default" },
                  ...selectItems(models, (m) => m.id, (m) => m.label),
                ]}
                value={activeModelId ?? "__default__"}
                onValueChange={(v) => {
                  if (!v) return;
                  if (v === "__default__") setModelId(null);
                  else setModelId(v);
                }}
              >
                <SelectTrigger size="sm" className="w-[180px] font-mono text-xs">
                  <Cpu className="size-3 shrink-0" />
                  <SelectValue placeholder="Default model" />
                </SelectTrigger>
                <SelectContent align="start" side="bottom" sideOffset={6}>
                  <SelectGroup>
                    <SelectItem value="__default__" className="font-mono text-xs">
                      Agent default
                    </SelectItem>
                    {models.map((m) => (
                      <SelectItem key={m.id} value={m.id} className="font-mono text-xs">
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            )}

            {/* Mobile session picker */}
            <div className="sm:hidden">
              <Select
                items={selectItems(sessions, (s) => s.key, (s) => s.title || "New chat")}
                value={activeKey ?? undefined}
                onValueChange={(v) => {
                  if (v) setActiveKey(v);
                }}
              >
                <SelectTrigger size="sm" className="w-[150px] font-mono text-xs">
                  <SelectValue placeholder="Session" />
                </SelectTrigger>
                <SelectContent align="start" side="bottom" sideOffset={6}>
                  <SelectGroup>
                    {sessions.map((s) => (
                      <SelectItem key={s.key} value={s.key} className="font-mono text-xs">
                        {s.title || "New chat"}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-2 sm:hidden"
              onClick={newChat}
              title="New chat"
            >
              +
            </Button>

            <div className="ml-auto flex items-center gap-2">
              <Badge variant={stateVariant[connState]} className="text-[10px]">
                {stateLabel[connState]}
              </Badge>
              {(connState === "error" || connState === "closed") && (
                <Button variant="outline" size="sm" className="h-8" onClick={reconnect}>
                  <RefreshCw className="mr-1.5 size-3" />
                  Reconnect
                </Button>
              )}
            </div>
          </div>

          {(error || gatewayMessage) && (
            <div className="mx-3 mt-2 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <span className="break-all">{error || gatewayMessage}</span>
            </div>
          )}
          {connState === "pairing" && (
            <div className="mx-3 mt-2 rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              First connection — pairing the {BRAND_NAME} Chat device with your OpenClaw gateway
              (device approval is always required)…
            </div>
          )}

          <div className="flex min-h-0 flex-1 flex-col">
            <MessageScrollerProvider autoScroll defaultScrollPosition="end">
              <div className="relative min-h-0 flex-1 overflow-hidden">
                <MessageScroller className="size-full">
                  <MessageScrollerViewport>
                    <MessageScrollerContent className="gap-5 px-4 py-4">
                      {historyLoading && messages.length === 0 ? (
                        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                          <Loader2 className="mr-2 size-4 animate-spin" />
                          Loading history…
                        </div>
                      ) : messages.length === 0 ? (
                        <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
                          <Bot className="mb-1 size-10 text-muted-foreground/30" />
                          <p>
                            Send a message to start talking with{" "}
                            {activeSession?.title && activeSession.title !== "New chat"
                              ? `"${activeSession.title}"`
                              : "your OpenClaw agents"}
                            .
                          </p>
                        </div>
                      ) : (
                        messages.map((msg, idx) => {
                          const isUser = msg.role === "user";
                          const isStreaming =
                            !isUser && idx === messages.length - 1 && connState === "streaming";
                          return (
                            <MessageScrollerItem
                              key={`${activeKey ?? "s"}-${idx}`}
                              messageId={`${activeKey ?? "s"}-${idx}`}
                              scrollAnchor={isUser}
                            >
                              <ChatBubble
                                msg={msg}
                                isUser={isUser}
                                isStreaming={isStreaming}
                              />
                            </MessageScrollerItem>
                          );
                        })
                      )}

                      {connState === "streaming" &&
                        messages.length > 0 &&
                        messages[messages.length - 1]?.role === "assistant" &&
                        !messages[messages.length - 1]?.content && (
                          <Marker role="status">
                            <MarkerContent className="animate-pulse">
                              OpenClaw is generating…
                            </MarkerContent>
                          </Marker>
                        )}
                    </MessageScrollerContent>
                  </MessageScrollerViewport>
                  <MessageScrollerButton />
                </MessageScroller>
              </div>

              <div className="flex shrink-0 flex-col gap-2 border-t border-border px-3 py-3">
                <form onSubmit={handleSubmit} className="flex w-full items-end gap-2">
                  <Textarea
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    rows={1}
                    placeholder={
                      connState === "streaming" ? "Generating…" : "Message OpenClaw…"
                    }
                    disabled={connState === "streaming"}
                    aria-label="Message OpenClaw"
                    className="max-h-32 min-h-10 flex-1 resize-none text-sm"
                  />
                  {connState === "streaming" ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="size-10 shrink-0"
                      onClick={stop}
                      title="Stop"
                      aria-label="Stop generating"
                    >
                      <Square className="size-4" />
                    </Button>
                  ) : (
                    <Button
                      type="submit"
                      size="icon"
                      disabled={!canSend}
                      className="size-10 shrink-0"
                      title={
                        connState === "connecting" || connState === "pairing"
                          ? "Connecting…"
                          : "Send"
                      }
                      aria-label="Send message"
                    >
                      {connState === "connecting" || connState === "pairing" ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <ArrowUp className="size-4" />
                      )}
                    </Button>
                  )}
                </form>
                <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <Kbd>Enter</Kbd>
                    Send
                  </span>
                  <span className="flex items-center gap-1.5">
                    <KbdGroup>
                      <Kbd>Shift</Kbd>
                      <Kbd>Enter</Kbd>
                    </KbdGroup>
                    New Line
                  </span>
                </div>
              </div>
            </MessageScrollerProvider>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A single chat message bubble. Assistant messages render as markdown; user
 *  messages render as plain whitespace-pre-wrap text. Both get a hover copy
 *  button. */
function ChatBubble({
  msg,
  isUser,
  isStreaming,
}: {
  msg: ChatMessage;
  isUser: boolean;
  isStreaming: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(() => {
    navigator.clipboard
      ?.writeText(msg.content)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      })
      .catch(() => {
        /* ignore */
      });
  }, [msg.content]);

  return (
    <Message align={isUser ? "end" : "start"}>
      <MessageAvatar>
        <Avatar className="size-8 border border-border">
          <AvatarFallback
            className={cn(
              "text-xs font-medium",
              isUser ? "bg-muted text-muted-foreground" : "bg-primary text-primary-foreground",
            )}
          >
            {isUser ? <User className="size-3.5" /> : <Bot className="size-3.5" />}
          </AvatarFallback>
        </Avatar>
      </MessageAvatar>
      <MessageContent>
        <Bubble variant={isUser ? "default" : "muted"} align={isUser ? "end" : "start"}>
          <BubbleContent className="relative text-sm">
            {isUser ? (
              <span className="whitespace-pre-wrap">{msg.content}</span>
            ) : (
              <Markdown content={msg.content || ""} />
            )}
            {isStreaming && (
              <span className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-foreground/70 align-middle" />
            )}
            <button
              type="button"
              onClick={handleCopy}
              className="absolute -top-2 right-0 opacity-0 transition-opacity group-hover/message:opacity-100 focus:opacity-100"
              aria-label="Copy message"
            >
              <span className="inline-flex size-5 items-center justify-center rounded-sm border border-border bg-background text-muted-foreground hover:text-foreground">
                {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
              </span>
            </button>
          </BubbleContent>
        </Bubble>
        {!isUser && msg.usage && (
          <MessageFooter>
            <UsageChip usage={msg.usage} />
          </MessageFooter>
        )}
      </MessageContent>
    </Message>
  );
}

/** Small token/context usage chip shown under assistant messages when available. */
function UsageChip({ usage }: { usage: MessageUsage }) {
  const parts: string[] = [];
  if (typeof usage.input === "number") parts.push(`${usage.input.toLocaleString()} in`);
  if (typeof usage.output === "number") parts.push(`${usage.output.toLocaleString()} out`);
  if (parts.length === 0 && typeof usage.total === "number") {
    parts.push(`${usage.total.toLocaleString()} tok`);
  }
  if (typeof usage.contextUsed === "number") {
    const ctx = usage.contextLimit
      ? `${usage.contextUsed.toLocaleString()}/${usage.contextLimit.toLocaleString()}`
      : usage.contextUsed.toLocaleString();
    parts.push(`ctx ${ctx}`);
  }
  if (parts.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-x-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground/70">
      {parts.map((p, i) => (
        <span key={i}>{p}</span>
      ))}
    </div>
  );
}
