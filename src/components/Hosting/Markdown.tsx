import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";
import rehypeHighlight from "rehype-highlight";
import type { Components } from "react-markdown";
import { cn } from "@/lib/utils";
import { normalizeSafeChatHref } from "@/lib/safeChatHref";

/**
 * Same-origin portal paths only (`/pricing`, `/docs/...`), including absolute
 * http(s) URLs rewritten to path when origin matches the current window.
 * External hosts, protocol-relative (`//evil`), and non-http schemes stay
 * plaintext so support-chat markdown cannot phish via clickable outbound links.
 */
function resolveChatHref(href: string | undefined): string | null {
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : undefined;
  return normalizeSafeChatHref(href, origin);
}

const markdownComponents: Components = {
  a: ({ href, children }) => {
    const safe = resolveChatHref(href);
    if (safe) {
      return (
        <a href={safe} className="text-primary underline underline-offset-2">
          {children}
        </a>
      );
    }
    // External / unsafe — render as non-clickable plaintext (keep link text).
    return <span>{children}</span>;
  },
  img: ({ alt }) => (alt ? <span>{alt}</span> : null),
};

/**
 * Small markdown renderer for chat assistant messages and ticket bodies.
 * Reuses lowlight/highlight.js (via rehype-highlight) and mirrors the One-Dark
 * token palette used by the TipTap editor (src/index.css) under a chat-scoped
 * class so it doesn't leak. `invert` defaults to true for dark chat bubbles;
 * pass false for light/muted ticket surfaces.
 */
export default function Markdown({
  content,
  className,
  invert = true,
}: {
  content: string;
  className?: string;
  invert?: boolean;
}) {
  return (
    <div
      className={cn(
        "openclaw-md prose prose-sm max-w-none",
        invert && "prose-invert",
        "prose-p:my-2 prose-p:leading-relaxed",
        "prose-pre:my-2 prose-pre:bg-[hsl(220_14%_12%)] prose-pre:text-[#e4e4e7] prose-pre:rounded-md prose-pre:px-4 prose-pre:py-3 prose-pre:text-[13px] prose-pre:leading-relaxed prose-pre:overflow-x-auto",
        "prose-code:rounded prose-code:bg-muted/60 prose-code:px-1 prose-code:py-0.5 prose-code:text-[0.85em] prose-code:font-mono",
        "prose-code:before:content-none prose-code:after:content-none",
        "prose-a:text-primary prose-a:underline prose-a:underline-offset-2",
        "prose-ul:my-2 prose-ol:my-2 prose-li:my-0",
        "prose-headings:font-semibold prose-headings:my-2",
        "prose-strong:text-foreground",
        "prose-blockquote:border-l-primary/40 prose-blockquote:pl-3 prose-blockquote:text-muted-foreground",
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        rehypePlugins={[rehypeHighlight]}
        components={markdownComponents}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
