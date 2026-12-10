/**
 * Site-wide floating AI support chat (Z.AI GLM), guests + authenticated.
 *
 * Visual identity: “Support Console” — portal chrome (primary left rail,
 * square geometry).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, type Variants } from "framer-motion";
import {
  Loader2,
  MessageCircle,
  Send,
  Ticket,
  X,
  RotateCcw,
  LogIn,
  Mail,
  ExternalLink,
  BookOpen,
  CircleHelp,
  DollarSign,
  Copy,
  Check,
  Square,
  RefreshCcw,
  Server,
  Globe,
  Wallet,
  Maximize2,
  Minimize2,
  Bot,
  User,
  FileText,
  Sparkles,
  Network,
  Container,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import {
  Message,
  MessageAvatar,
  MessageContent,
} from "@/components/ui/message";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import Markdown from "@/components/hosting/Markdown";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { BRAND_NAME } from "@/lib/brand";
import { toast } from "@/lib/toast";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import {
  useSupportChat,
  type SupportChatMessage,
  type SupportChatSource,
  type SupportPricingCard,
} from "@/hooks/useSupportChat";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import {
  useHostingStatus,
  useVpsProductStatus,
} from "@/hooks/useHosting";
import { usePlatformStatus } from "@/hooks/usePlatform";

const RELATED_VISIBLE = 3;
const SCROLL_NEAR_BOTTOM_PX = 80;

const panelSpring = {
  type: "spring" as const,
  stiffness: 360,
  damping: 26,
  mass: 0.8,
};

const panelSpringSoft = {
  type: "spring" as const,
  stiffness: 300,
  damping: 30,
  mass: 0.9,
};

interface ProductVisibilityFlags {
  vps: boolean;
  hosting: boolean;
  platform: boolean;
}

/** Suggested prompts follow the admin product toggles — never suggest a disabled product. */
function buildEmptyPrompts({
  vps,
  hosting,
  platform,
}: ProductVisibilityFlags) {
  const prompts: Array<{ label: string; icon: typeof Server }> = [
    { label: "How do I add funds to my wallet?", icon: Wallet },
  ];
  if (vps) {
    prompts.push({ label: "Find the cheapest VPS", icon: Server });
    prompts.push({ label: "How do reserved IPs work?", icon: Network });
  }
  if (vps && hosting) {
    prompts.push({ label: "Compare VPS and web hosting", icon: Globe });
  }
  if (hosting) {
    prompts.push({ label: "What does web hosting include?", icon: Globe });
  }
  if (platform) {
    prompts.push({ label: "What is App Platform?", icon: Container });
  }
  return prompts.slice(0, 4);
}

function buildScopeLabel({ vps, hosting, platform }: ProductVisibilityFlags) {
  const names: string[] = [];
  if (vps) names.push("VPS");
  if (hosting) names.push("web hosting");
  if (platform) names.push("App Platform");
  const scope = [...names, "billing", "live public pricing"];
  if (scope.length === 2) return `${scope[0]} and ${scope[1]}`;
  return `${scope.slice(0, -1).join(", ")}, and ${scope[scope.length - 1]}`;
}

const RESOURCE_LINKS = [
  { to: "/docs", label: "Docs", icon: BookOpen },
  { to: "/faq", label: "FAQ", icon: CircleHelp },
  { to: "/pricing", label: "Pricing", icon: DollarSign },
  { to: "/support", label: "Tickets", icon: Ticket },
] as const;

function contentContainerVariants(reducedMotion: boolean): Variants {
  return {
    hidden: { opacity: reducedMotion ? 1 : 0 },
    show: {
      opacity: 1,
      transition: reducedMotion
        ? { duration: 0.01 }
        : { staggerChildren: 0.06, delayChildren: 0.08 },
    },
    exit: {
      opacity: 0,
      transition: { duration: reducedMotion ? 0.01 : 0.14 },
    },
  };
}

function contentItemVariants(reducedMotion: boolean): Variants {
  return {
    hidden: reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 },
    show: {
      opacity: 1,
      y: 0,
      transition: reducedMotion
        ? { duration: 0.01 }
        : { duration: 0.32, ease: [0.22, 1, 0.36, 1] },
    },
    exit: {
      opacity: 0,
      y: reducedMotion ? 0 : 4,
      transition: { duration: reducedMotion ? 0.01 : 0.12 },
    },
  };
}

/** Title-only related links — useful but small (not search-result cards). */
function RelatedSources({
  sources,
  visible,
}: {
  sources?: SupportChatSource[];
  visible: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!visible || !sources || sources.length === 0) return null;

  const showAll = expanded || sources.length <= RELATED_VISIBLE;
  const list = showAll ? sources : sources.slice(0, RELATED_VISIBLE);
  const hidden = sources.length - RELATED_VISIBLE;

  return (
    <div className="mt-2 max-w-[min(100%,24rem)] space-y-1.5">
      <p className="px-0.5 font-mono text-[9px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
        Related
      </p>
      <div className="flex flex-wrap gap-1.5">
        {list.map((s) => (
          <Link
            key={`${s.type}-${s.url}-${s.title}`}
            to={s.url}
            title={s.snippet || s.title}
            className="group/chip inline-flex max-w-full items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/45 hover:bg-primary/5 hover:text-foreground"
          >
            <span className="inline-flex size-4 shrink-0 items-center justify-center bg-muted text-muted-foreground group-hover/chip:bg-primary/15 group-hover/chip:text-primary">
              {s.type === "pricing" ? (
                <DollarSign className="size-2.5" />
              ) : s.type === "faq" ? (
                <CircleHelp className="size-2.5" />
              ) : (
                <FileText className="size-2.5" />
              )}
            </span>
            <span className="truncate">{s.title}</span>
          </Link>
        ))}
        {!showAll && hidden > 0 && (
          <button
            type="button"
            className="border border-dashed border-border bg-muted/30 px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            onClick={() => setExpanded(true)}
          >
            +{hidden} more
          </button>
        )}
      </div>
    </div>
  );
}

/** Dense one-line pricing rows (pricing-intent turns only). */
function PricingStrip({
  cards,
  visible,
}: {
  cards?: SupportPricingCard[];
  visible: boolean;
}) {
  const { formatPrice, formatPriceHourly } = useMoneyFormat();
  if (!visible || !cards || cards.length === 0) return null;
  const cheapestIndex = cards.findIndex((card) => card.product === "vps");
  const pricingUrl = cards.some((c) => c.product === "vps")
    ? "/pricing"
    : cards.some((c) => c.product === "platform")
      ? "/platform"
      : (cards[0]?.url ?? "/pricing");

  return (
    <div
      className="mt-2 max-w-[min(100%,24rem)] space-y-1.5"
      aria-label="Current public pricing"
    >
      <p className="px-0.5 font-mono text-[9px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
        Pricing
      </p>
      <div className="rounded-lg border border-border border-l-2 border-l-primary bg-card divide-y divide-border/70">
        {cards.map((card, index) => {
          const isLowest = card.product === "vps" && index === cheapestIndex;
          const rate =
            card.billing === "hourly"
              ? `${formatPriceHourly(card.hourlyPrice ?? 0)}/hr`
              : `${formatPrice(card.price)}/mo`;
          return (
            <div
              key={`${card.product}-${card.name}`}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="truncate font-medium text-foreground">
                  {card.name}
                </span>
                <span className="shrink-0 font-mono text-[9px] uppercase tracking-wide text-muted-foreground">
                  {card.product}
                </span>
                {isLowest && (
                  <span className="shrink-0 border border-primary/40 bg-primary/15 px-1 py-px font-mono text-[9px] font-medium uppercase tracking-wide text-primary">
                    Lowest
                  </span>
                )}
              </div>
              <span className="shrink-0 font-mono font-semibold tabular-nums text-foreground">
                {rate}
              </span>
            </div>
          );
        })}
      </div>
      <Link
        to={pricingUrl}
        className="inline-flex items-center gap-1 px-0.5 text-[11px] text-primary hover:underline"
      >
        View full pricing <ExternalLink className="size-3" />
      </Link>
    </div>
  );
}

function SupportChatBubble({
  message,
  isStreaming,
  showSecondary,
  reducedMotion,
}: {
  message: SupportChatMessage;
  isStreaming: boolean;
  showSecondary: boolean;
  reducedMotion: boolean;
}) {
  const isUser = message.role === "user";
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(() => {
    if (!message.content) return;
    navigator.clipboard
      ?.writeText(message.content)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      })
      .catch(() => {
        toast.error("Unable to copy response");
      });
  }, [message.content]);

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: reducedMotion ? 0.01 : 0.22,
        ease: [0.22, 1, 0.36, 1],
      }}
    >
      <Message align={isUser ? "end" : "start"}>
        <MessageAvatar>
          <Avatar
            className={cn(
              "size-8 border",
              isUser
                ? "border-border"
                : "border-primary/40 ring-2 ring-primary/15",
              isStreaming && "ring-primary/35",
            )}
            size="sm"
          >
            <AvatarFallback
              className={cn(
                "text-xs font-medium",
                isUser
                  ? "bg-muted text-muted-foreground"
                  : "bg-primary text-primary-foreground",
              )}
            >
              {isUser ? (
                <User className="size-3.5" />
              ) : (
                <Bot className="size-3.5" />
              )}
            </AvatarFallback>
          </Avatar>
        </MessageAvatar>
        <MessageContent className="min-w-0 gap-1.5">
          <Bubble
            variant={isUser ? "default" : "outline"}
            align={isUser ? "end" : "start"}
            className={cn(
              !isUser &&
                "*:data-[slot=bubble-content]:border-l-2 *:data-[slot=bubble-content]:border-l-primary/50 *:data-[slot=bubble-content]:bg-card",
            )}
          >
            <BubbleContent className="relative min-w-0 max-w-full text-sm leading-relaxed">
              {isUser ? (
                <span className="whitespace-pre-wrap break-words">
                  {message.content}
                </span>
              ) : message.content ? (
                <>
                  <Markdown
                    content={message.content}
                    className="min-w-0 max-w-full text-sm prose-p:my-1.5 prose-ul:my-1.5 prose-ol:my-1.5 prose-headings:my-1.5"
                  />
                  {isStreaming && (
                    <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-primary align-middle" />
                  )}
                </>
              ) : isStreaming ? (
                <span className="inline-flex items-center gap-2 text-muted-foreground">
                  <span className="flex items-end gap-0.5" aria-hidden="true">
                    {[0, 1, 2].map((i) => (
                      <motion.span
                        key={i}
                        className="h-1.5 w-1.5 bg-primary"
                        animate={
                          reducedMotion
                            ? undefined
                            : { opacity: [0.3, 1, 0.3], scaleY: [0.6, 1, 0.6] }
                        }
                        transition={{
                          duration: 0.9,
                          repeat: Infinity,
                          delay: i * 0.12,
                          ease: "easeInOut",
                        }}
                      />
                    ))}
                  </span>
                  <span className="font-mono text-[11px] tracking-wide">
                    Thinking…
                  </span>
                </span>
              ) : null}
            </BubbleContent>
          </Bubble>

          {!isUser && message.content && !isStreaming && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 border border-transparent px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:border-border hover:bg-muted/50 hover:text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                aria-label="Copy message"
              >
                {copied ? (
                  <Check className="size-3 text-primary" />
                ) : (
                  <Copy className="size-3" />
                )}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          )}

          {!isUser && (
            <>
              <PricingStrip cards={message.pricing} visible={showSecondary} />
              <RelatedSources
                sources={message.sources}
                visible={showSecondary}
              />
            </>
          )}
        </MessageContent>
      </Message>
    </motion.div>
  );
}

function EmptyState({
  isLoggedIn,
  reducedMotion,
  onPrompt,
  prompts,
  scopeLabel,
}: {
  isLoggedIn: boolean;
  reducedMotion: boolean;
  onPrompt: (label: string) => void;
  prompts: Array<{ label: string; icon: typeof Server }>;
  scopeLabel: string;
}) {
  return (
    <div className="flex flex-col gap-4 py-1">
      <motion.div
        className="rounded-lg relative overflow-hidden border border-border border-l-2 border-l-primary bg-card p-4"
        initial={reducedMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reducedMotion ? 0.01 : 0.3 }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_0%_0%,color-mix(in_oklab,var(--primary)_12%,transparent),transparent_55%)]"
        />
        <div className="relative flex items-start gap-3">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-md border border-primary/30 bg-primary text-primary-foreground shadow-[0_0_24px_-4px] shadow-primary/40">
            <Sparkles className="size-5" />
          </span>
          <div className="min-w-0 space-y-1">
            <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-primary">
              Support console
            </p>
            <p className="text-sm font-medium text-foreground">
              Ask {BRAND_NAME} support
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {scopeLabel} — grounded in official docs and FAQ.
            </p>
          </div>
        </div>
      </motion.div>

      <div className="grid gap-2 sm:grid-cols-2">
        {prompts.map(({ label, icon: Icon }, i) => (
          <motion.button
            key={label}
            type="button"
            onClick={() => onPrompt(label)}
            className="group flex items-start gap-2.5 rounded-lg border border-border bg-card p-2.5 text-left transition-colors hover:border-primary/45 hover:bg-primary/5"
            initial={reducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: reducedMotion ? 0.01 : 0.24,
              delay: reducedMotion ? 0 : 0.12 + i * 0.05,
              ease: [0.22, 1, 0.36, 1],
            }}
            whileHover={reducedMotion ? undefined : { y: -1 }}
            whileTap={reducedMotion ? undefined : { scale: 0.98 }}
          >
            <span className="inline-flex size-8 shrink-0 items-center justify-center border border-border bg-muted/60 text-muted-foreground transition-colors group-hover:border-primary/30 group-hover:bg-primary/10 group-hover:text-primary">
              <Icon className="size-3.5" />
            </span>
            <span className="pt-1 text-xs leading-snug text-muted-foreground transition-colors group-hover:text-foreground">
              {label}
            </span>
          </motion.button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border/70 pt-3 text-xs text-muted-foreground">
        <Link
          to="/pricing"
          className="inline-flex items-center gap-1 text-primary hover:underline"
        >
          <DollarSign className="size-3.5" /> Browse pricing
          <ExternalLink className="size-3" />
        </Link>
        <span className="text-border" aria-hidden="true">
          ·
        </span>
        <span>
          Still stuck?{" "}
          {isLoggedIn ? (
            <>
              Create a ticket from this chat, or open{" "}
              <Link
                to="/support"
                className="text-primary underline-offset-2 hover:underline"
              >
                /support
              </Link>
              .
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="text-primary underline-offset-2 hover:underline"
                onClick={() => {
                  try {
                    sessionStorage.setItem("postLoginRedirect", "/support");
                  } catch {
                    // ignore
                  }
                }}
              >
                Sign in
              </Link>{" "}
              for tickets, or{" "}
              <Link
                to="/contact"
                className="text-primary underline-offset-2 hover:underline"
              >
                Contact
              </Link>
              .
            </>
          )}
        </span>
      </div>
    </div>
  );
}

export default function SupportChatWidget() {
  const { user, loading: authLoading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const reducedMotion = usePrefersReducedMotion();
  const hideOnBlocked = location.pathname === "/blocked";
  const { data: vpsStatus } = useVpsProductStatus();
  const { data: hostingStatus } = useHostingStatus();
  const { data: platformStatus } = usePlatformStatus();
  const vpsEnabled = vpsStatus?.enabled === true;
  const hostingEnabled = hostingStatus?.enabled === true;
  const platformEnabled = platformStatus?.enabled === true;
  const emptyPrompts = useMemo(
    () =>
      buildEmptyPrompts({
        vps: vpsEnabled,
        hosting: hostingEnabled,
        platform: platformEnabled,
      }),
    [vpsEnabled, hostingEnabled, platformEnabled],
  );
  const scopeLabel = useMemo(
    () =>
      buildScopeLabel({
        vps: vpsEnabled,
        hosting: hostingEnabled,
        platform: platformEnabled,
      }),
    [vpsEnabled, hostingEnabled, platformEnabled],
  );
  const {
    statusLoading,
    enabled,
    open,
    setOpen,
    messages,
    streaming,
    cancelStream,
    retryLastMessage,
    error,
    suggestEscalate,
    setSuggestEscalate,
    escalating,
    sendMessage,
    reset,
    escalateToTicket,
    prepareGuestHandoff,
    hasHandoffTranscript,
  } = useSupportChat({ enabled: !hideOnBlocked });

  const [draft, setDraft] = useState("");
  const [pendingHandoff, setPendingHandoff] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const scrollRootRef = useRef<HTMLDivElement | null>(null);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fabRef = useRef<HTMLButtonElement | null>(null);
  const openRef = useRef(open);
  const restoreFocusRef = useRef(true);

  openRef.current = open;

  const openChat = useCallback(() => {
    restoreFocusRef.current = true;
    setOpen(true);
  }, [setOpen]);

  const closeChat = useCallback(
    (restoreFocus = true) => {
      restoreFocusRef.current = restoreFocus;
      setOpen(false);
    },
    [setOpen],
  );

  const handlePanelExitComplete = useCallback(() => {
    if (openRef.current) return;

    setFullscreen(false);

    const shouldRestoreFocus = restoreFocusRef.current;
    restoreFocusRef.current = false;
    if (shouldRestoreFocus && typeof window !== "undefined") {
      window.requestAnimationFrame(() => fabRef.current?.focus());
    }
  }, []);

  const lastAssistantId = [...messages]
    .reverse()
    .find((m) => m.role === "assistant")?.id;

  const isNearBottom = useCallback(() => {
    const root = scrollRootRef.current;
    if (!root) return true;
    const viewport =
      root.querySelector<HTMLElement>("[data-slot='scroll-area-viewport']") ??
      root.querySelector<HTMLElement>("[data-radix-scroll-area-viewport]");
    if (!viewport) return true;
    const remaining =
      viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    return remaining <= SCROLL_NEAR_BOTTOM_PX;
  }, []);

  const scrollAnchorIntoView = useCallback(
    (behavior: ScrollBehavior = "smooth") => {
      const el = anchorRef.current;
      if (!el) return;
      el.scrollIntoView({ behavior, block: "nearest", inline: "nearest" });
    },
    [],
  );

  useEffect(() => {
    if (!open) return;
    if (!stickToBottomRef.current && !isNearBottom()) return;
    stickToBottomRef.current = true;
    scrollAnchorIntoView(streaming ? "auto" : "smooth");
  }, [messages, open, streaming, isNearBottom, scrollAnchorIntoView]);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (fullscreen) {
        setFullscreen(false);
        return;
      }
      closeChat();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, fullscreen, closeChat]);

  useEffect(() => {
    if (user && !authLoading && hasHandoffTranscript()) {
      setPendingHandoff(true);
    }
  }, [user, authLoading, hasHandoffTranscript]);

  useEffect(() => {
    if (!open) return;
    const root = scrollRootRef.current;
    if (!root) return;
    const viewport =
      root.querySelector<HTMLElement>("[data-slot='scroll-area-viewport']") ??
      root.querySelector<HTMLElement>("[data-radix-scroll-area-viewport]");
    if (!viewport) return;
    const onScroll = () => {
      stickToBottomRef.current = isNearBottom();
    };
    viewport.addEventListener("scroll", onScroll, { passive: true });
    return () => viewport.removeEventListener("scroll", onScroll);
  }, [open, isNearBottom]);

  if (hideOnBlocked || statusLoading || !enabled) {
    return null;
  }

  const isLoggedIn = Boolean(user) && !authLoading;
  const showEscalateStrip =
    Boolean(error) || suggestEscalate || pendingHandoff;

  const onSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || streaming) return;
    setDraft("");
    stickToBottomRef.current = true;
    await sendMessage(text);
  };

  const onEscalateTicket = async () => {
    const ticketId = await escalateToTicket();
    if (ticketId) {
      toast.success("Support ticket created");
      closeChat(false);
      navigate(`/support/${ticketId}`);
    }
  };

  const onGuestContact = () => {
    prepareGuestHandoff();
    closeChat(false);
    navigate("/contact?handoff=1");
  };

  const onGuestLogin = () => {
    prepareGuestHandoff();
    try {
      sessionStorage.setItem("postLoginRedirect", "/support");
    } catch {
      // ignore
    }
    closeChat(false);
    navigate("/login");
  };

  const itemVariants = contentItemVariants(reducedMotion);
  const containerVariants = contentContainerVariants(reducedMotion);
  const sessionMeta = streaming
    ? "composing reply…"
    : "session · grounded · live pricing";

  return (
    <TooltipProvider delayDuration={300}>
      <div
        className={cn(
          "pointer-events-none fixed z-[60] flex flex-col",
          fullscreen ? "inset-0" : "bottom-12 right-4 items-end gap-2.5",
        )}
      >
        {/* Fullscreen scrim */}
        <AnimatePresence>
          {fullscreen && open && (
            <motion.div
              key="support-scrim"
              aria-hidden="true"
              className="pointer-events-auto absolute inset-0 bg-background/65"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reducedMotion ? 0.01 : 0.22 }}
              onClick={() => setFullscreen(false)}
            />
          )}
        </AnimatePresence>

        <AnimatePresence
          initial={false}
          onExitComplete={handlePanelExitComplete}
        >
          {open && (
            <motion.div
              key="support-chat-panel"
              initial={
                reducedMotion
                  ? false
                  : fullscreen
                    ? { opacity: 0, y: 8, scale: 0.99 }
                    : { opacity: 0, x: 18, y: 28, scale: 0.8 }
              }
              animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
              exit={
                reducedMotion
                  ? { opacity: 0 }
                  : fullscreen
                    ? { opacity: 0, y: 8, scale: 0.99 }
                    : { opacity: 0, x: 14, y: 22, scale: 0.86 }
              }
              transition={
                reducedMotion
                  ? { duration: 0.01 }
                  : fullscreen
                    ? panelSpringSoft
                    : panelSpring
              }
              style={{
                transformOrigin: fullscreen ? "center center" : "bottom right",
              }}
              className={cn(
                "relative z-10 pointer-events-auto flex flex-col overflow-hidden rounded-lg border border-border border-l-2 border-l-primary bg-background shadow-lg shadow-primary/10",
                fullscreen
                  ? "m-3 h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)] min-h-0 flex-1 sm:m-6 sm:h-[calc(100%-3rem)] sm:w-[calc(100%-3rem)]"
                  : "h-[min(720px,80vh)] w-[min(480px,calc(100vw-2rem))]",
              )}
              id="support-chat-dialog"
              role="dialog"
              aria-labelledby="support-chat-title"
              aria-describedby="support-chat-status"
              aria-modal={fullscreen || undefined}
            >
              {/* Ambient header wash */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 z-0 h-28 bg-gradient-to-b from-primary/8 via-primary/[0.03] to-transparent"
              />

              <motion.div
                className="relative z-[1] flex min-h-0 flex-1 flex-col"
                variants={containerVariants}
                initial="hidden"
                animate="show"
                exit="exit"
              >
                {/* Header */}
                <motion.header
                  variants={itemVariants}
                  className="flex shrink-0 items-start justify-between gap-2 border-b border-border bg-card px-3 py-2.5"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center border border-primary/35 bg-primary text-primary-foreground shadow-[0_0_20px_-6px] shadow-primary/50">
                      <Bot className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <p
                        id="support-chat-title"
                        className="truncate text-sm font-semibold tracking-tight text-foreground"
                      >
                        {BRAND_NAME} Support
                      </p>
                      <p
                        id="support-chat-status"
                        className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground"
                      >
                        <span
                          className={cn(
                            "size-1.5 shrink-0 rounded-full",
                            streaming
                              ? "animate-pulse bg-amber-400"
                              : "bg-emerald-500",
                          )}
                          aria-hidden="true"
                        />
                        <span>
                          {streaming ? "Replying…" : "Online · AI assistant"}
                        </span>
                      </p>
                      <p className="mt-1 font-mono text-[10px] tracking-wide text-primary/80">
                        {sessionMeta}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <nav
                      className="mr-0.5 hidden items-center gap-0.5 border-r border-border pr-1 sm:flex"
                      aria-label="Support resources"
                    >
                      {RESOURCE_LINKS.map(({ to, label, icon: Icon }) => (
                        <Tooltip key={to}>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              className="text-muted-foreground"
                              asChild
                            >
                              <Link to={to} aria-label={label}>
                                <Icon className="size-3.5" />
                              </Link>
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="bottom">{label}</TooltipContent>
                        </Tooltip>
                      ))}
                    </nav>

                    <div className="flex items-center gap-0.5 border border-border bg-muted/40 p-0.5">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Reset conversation"
                            onClick={reset}
                            disabled={streaming || messages.length === 0}
                          >
                            <RotateCcw className="size-3.5" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">Reset</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={
                              fullscreen
                                ? "Exit fullscreen"
                                : "Enter fullscreen"
                            }
                            aria-pressed={fullscreen}
                            onClick={() => setFullscreen((v) => !v)}
                          >
                            {fullscreen ? (
                              <Minimize2 className="size-3.5" />
                            ) : (
                              <Maximize2 className="size-3.5" />
                            )}
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">
                          {fullscreen ? "Exit fullscreen" : "Fullscreen"}
                        </TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Close support chat"
                            onClick={() => closeChat()}
                          >
                            <X className="size-3.5" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">Close</TooltipContent>
                      </Tooltip>
                    </div>
                  </div>
                </motion.header>

                {/* Thread */}
                <motion.div
                  variants={itemVariants}
                  ref={scrollRootRef}
                  className="min-h-0 flex-1 bg-background/50"
                >
                  <ScrollArea className="h-full px-3 py-3">
                    <div
                      className={cn(fullscreen && "mx-auto w-full max-w-3xl")}
                    >
                      {messages.length === 0 ? (
                        <EmptyState
                          isLoggedIn={isLoggedIn}
                          reducedMotion={reducedMotion}
                          prompts={emptyPrompts}
                          scopeLabel={scopeLabel}
                          onPrompt={(label) => {
                            stickToBottomRef.current = true;
                            void sendMessage(label);
                          }}
                        />
                      ) : (
                        <div className="space-y-5">
                          {messages.map((m) => {
                            const isLastAssistant =
                              m.role === "assistant" &&
                              m.id === lastAssistantId;
                            const isStreamingThis =
                              isLastAssistant && streaming;
                            const showSecondary =
                              m.role === "assistant" &&
                              !(isLastAssistant && streaming);

                            return (
                              <div
                                key={m.id}
                                ref={
                                  isLastAssistant ? anchorRef : undefined
                                }
                              >
                                <SupportChatBubble
                                  message={m}
                                  isStreaming={isStreamingThis}
                                  showSecondary={showSecondary}
                                  reducedMotion={reducedMotion}
                                />
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </ScrollArea>
                </motion.div>

                {/* Escalate / error */}
                {showEscalateStrip && (
                  <motion.div
                    variants={itemVariants}
                    className={cn(
                      "space-y-2 border-t border-border px-3 py-2.5",
                      error
                        ? "border-l-2 border-l-destructive bg-destructive/5"
                        : "border-l-2 border-l-primary bg-primary/5",
                    )}
                  >
                    {error && (
                      <div
                        className="flex items-center justify-between gap-2"
                        role="alert"
                        aria-live="assertive"
                      >
                        <p className="text-xs text-destructive">{error}</p>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={streaming}
                          onClick={() => void retryLastMessage()}
                        >
                          <RefreshCcw className="size-3.5" /> Retry
                        </Button>
                      </div>
                    )}
                    {(suggestEscalate || pendingHandoff) && (
                      <div className="flex flex-wrap gap-1.5">
                        {isLoggedIn ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={
                              escalating ||
                              streaming ||
                              (messages.length === 0 && !pendingHandoff)
                            }
                            onClick={async () => {
                              await onEscalateTicket();
                              setPendingHandoff(false);
                            }}
                          >
                            {escalating ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <Ticket className="size-3.5" />
                            )}
                            {pendingHandoff && messages.length === 0
                              ? "Create ticket from chat"
                              : "Create ticket"}
                          </Button>
                        ) : (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={streaming || messages.length === 0}
                              onClick={onGuestLogin}
                            >
                              <LogIn className="size-3.5" />
                              Sign in for ticket
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={streaming || messages.length === 0}
                              onClick={onGuestContact}
                            >
                              <Mail className="size-3.5" />
                              Contact us
                            </Button>
                          </>
                        )}
                        {suggestEscalate && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setSuggestEscalate(false)}
                          >
                            Dismiss
                          </Button>
                        )}
                      </div>
                    )}
                  </motion.div>
                )}

                {/* Composer */}
                <motion.form
                  variants={itemVariants}
                  onSubmit={onSubmit}
                  className="shrink-0 border-t border-border bg-card p-2.5"
                >
                  <div className="flex items-end gap-2">
                    <div className="relative min-w-0 flex-1 border border-border bg-muted/25 focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/15">
                      <Textarea
                        ref={inputRef}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder="Ask a question…"
                        rows={1}
                        disabled={streaming}
                        aria-label="Support question"
                        className="min-h-[44px] max-h-32 resize-none rounded-none border-0 bg-transparent shadow-none focus-visible:ring-0"
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            void onSubmit();
                          }
                        }}
                      />
                      <div className="pointer-events-none absolute bottom-1.5 right-2 hidden items-center gap-1 sm:flex">
                        <Kbd className="h-4 min-w-0 px-1 text-[9px]">Enter</Kbd>
                        <span className="text-[9px] text-muted-foreground">
                          send
                        </span>
                      </div>
                    </div>
                    {streaming && (
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        className="size-10 shrink-0"
                        aria-label="Stop response"
                        onClick={cancelStream}
                      >
                        <Square className="size-3.5" />
                      </Button>
                    )}
                    <Button
                      type="submit"
                      size="icon"
                      className="size-10 shrink-0 shadow-md shadow-primary/20"
                      disabled={streaming || !draft.trim()}
                      aria-label="Send message"
                    >
                      {streaming ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Send className="size-4" />
                      )}
                    </Button>
                  </div>
                </motion.form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* FAB */}
        <AnimatePresence initial={false}>
          {!fullscreen && !open && (
            <motion.div
              key="support-chat-fab"
              initial={
                reducedMotion ? false : { opacity: 0, scale: 0.7, y: 12 }
              }
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={
                reducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.72, y: 10 }
              }
              transition={
                reducedMotion
                  ? { duration: 0.01 }
                  : {
                      type: "spring",
                      stiffness: 500,
                      damping: 24,
                      mass: 0.65,
                    }
              }
              className="pointer-events-auto z-10"
            >
              <motion.div
                className="group/fab relative"
                whileHover={reducedMotion ? undefined : { scale: 1.05 }}
                whileTap={reducedMotion ? undefined : { scale: 0.93 }}
                transition={{ type: "spring", stiffness: 520, damping: 22 }}
              >
                {/* Soft ring */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-1 border border-primary/25 opacity-0 transition-opacity group-hover/fab:opacity-100"
                />
                <Button
                  type="button"
                  size="icon"
                  className="size-11 shadow-lg shadow-primary/30"
                  ref={fabRef}
                  onClick={openChat}
                  aria-controls="support-chat-dialog"
                  aria-expanded={open}
                  aria-label="Open support chat"
                >
                  <MessageCircle className="size-5" />
                </Button>
                <span className="pointer-events-none absolute right-full top-1/2 mr-2 hidden -translate-y-1/2 whitespace-nowrap rounded-md border border-border bg-card px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground opacity-0 shadow-md transition-opacity group-hover/fab:opacity-100 sm:block">
                  Support
                </span>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </TooltipProvider>
  );
}
